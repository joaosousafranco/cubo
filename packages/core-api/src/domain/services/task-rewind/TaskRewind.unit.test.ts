import { Fail } from '@jsfsi-core/ts-crossplatform';

import { aFloor, aTask } from '../../../../test/builders';
import { flush, testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { InvalidRewindFailure } from '../../models/InvalidRewindFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import { WorkspaceFailure } from '../../models/WorkspaceFailure';

const LATER = '2026-12-12T12:00:00.000Z';

/** A task that ran two turns on the floor's folder, each ending with a checkpoint. */
async function twoTurns(options: Parameters<typeof testOffice>[0] = {}) {
  const office = testOffice(options);
  await office.tasksService.recover();
  const [start] = await office.tasksService.create({
    floorId: 'floor-1',
    prompt: 'Fix the VAT',
    target: { kind: 'person', staffId: 'staff-1' },
  });
  const taskId = start!.task.id;
  await flush();
  office.runtime.lastSession.emit({ type: 'message', role: 'agent', text: 'Fixed.' });
  office.runtime.lastSession.finishTurn();
  await flush();
  await office.tasksService.send(taskId, 'And the totals');
  await flush();
  office.runtime.lastSession.finishTurn();
  await flush();
  const [first, second] = office.checkpoints.taken.map((each) => each.label);
  return { office, taskId, first: first!, second: second! };
}

describe('TaskRewind', () => {
  it('keeps the files as each of a task’s turns left them, on its floor’s folder', async () => {
    // Act
    const { office, taskId, first, second } = await twoTurns();

    // Assert
    expect({
      taken: office.checkpoints.taken,
      checkpoints: office.journal.get(taskId)?.checkpoints,
    }).toEqual({
      taken: [
        { floorId: 'floor-1', taskId, folder: '/work/orders-api', label: first },
        { floorId: 'floor-1', taskId, folder: '/work/orders-api', label: second },
      ],
      checkpoints: [
        { entryId: first, at: TEST_NOW },
        { entryId: second, at: TEST_NOW },
      ],
    });
  });

  it('keeps no checkpoint when it cannot take one, nor for a sub-task, and forgets them when the task closes', async () => {
    // Arrange
    const office = testOffice({
      tasks: [
        aTask({ status: 'idle' }),
        aTask({ id: 'done', status: 'closed' }),
        aTask({ id: 'sub', status: 'idle', staffId: 'staff-9', parentTaskId: 'done' }),
      ],
    });
    await office.tasksService.recover();
    const turn = async (taskId: string) => {
      await office.tasksService.send(taskId, 'Go');
      await flush();
      office.runtime.lastSession.finishTurn();
      await flush();
    };

    // Act
    office.checkpoints.failing = true;
    await turn('task-1');
    office.checkpoints.failing = false;
    await turn('sub');
    await office.tasksService.close('task-1');

    // Assert
    expect({
      task: office.journal.get('task-1')?.checkpoints,
      sub: office.journal.get('sub')?.checkpoints,
      dropped: office.checkpoints.dropped,
    }).toEqual({
      task: undefined,
      sub: undefined,
      dropped: [{ floorId: 'floor-1', taskId: 'task-1' }],
    });
  });

  it('says which files a rewind puts back', async () => {
    // Arrange
    const { office, taskId, first } = await twoTurns();
    office.checkpoints.differing = ['src/vat.ts'];

    // Act
    const [preview] = await office.rewind.preview(taskId, first);

    // Assert
    expect(preview).toEqual({ files: ['src/vat.ts'] });
  });

  it('rewinds the files and the conversation to the turn, and starts the next session from a recap', async () => {
    // Arrange
    const { office, taskId, first } = await twoTurns();
    const session = office.runtime.lastSession;

    // Act
    const [, failure] = await office.rewind.rewind(taskId, first);
    await flush();
    const rewound = office.journal.get(taskId)!;
    const [entries] = await office.journal.transcript(taskId);
    await office.tasksService.send(taskId, 'Try the totals differently');
    await flush();
    office.runtime.lastSession.finishTurn();
    await flush();

    // Assert
    expect({
      failure,
      restored: office.checkpoints.restored,
      closed: session.closed,
      entries: entries?.map((entry) => (entry.kind === 'notice' ? entry.text : entry.kind)),
      checkpoints: rewound.checkpoints?.map((checkpoint) => checkpoint.entryId),
      session: rewound.sessionId,
      recap: rewound.recap,
      prompt: office.runtime.lastSession.prompts[0],
      after: office.journal.get(taskId)?.recap,
      newSession: office.runtime.lastSession !== session,
    }).toEqual({
      failure: undefined,
      restored: [{ floorId: 'floor-1', taskId, folder: '/work/orders-api', label: first }],
      closed: true,
      entries: ['user', 'agent', 'office:rewound'],
      checkpoints: [first],
      session: undefined,
      recap: expect.stringContaining('The user: Fix the VAT\nYou: Fixed.'),
      prompt: expect.stringMatching(
        /^\[The user rewound this task[\s\S]*You: Fixed\.\n\nFix the VAT\n\nTry the totals/,
      ),
      after: undefined,
      newSession: true,
    });
  });

  it('refuses a rewind that would undo another task’s work in the same folder, but not its own sub-task’s', async () => {
    // Arrange
    const { office, taskId, first } = await twoTurns({
      tasks: [
        aTask({ id: 'other', title: 'Totals', status: 'idle', staffId: 'staff-9' }),
        aTask({ id: 'mine', status: 'closed', staffId: 'staff-9', parentTaskId: 'task-1' }),
        aTask({ id: 'apart', status: 'idle', staffId: 'staff-9', worktree: aWorktree() }),
        aTask({ id: 'elsewhere', floorId: 'floor-2', status: 'idle', staffId: 'staff-9' }),
      ],
    });
    office.checkpoints.differing = ['docs/notes.md', 'src/vat.ts'];
    for (const id of ['other', 'mine', 'apart', 'elsewhere']) await office.journal.transcript(id);
    office.journal.rewrite('mine', [toolEntry('m', LATER, '/work/orders-api/docs/notes.md')]);
    office.journal.rewrite('apart', [toolEntry('a', LATER, '/work/orders-api/docs/notes.md')]);
    office.journal.rewrite('elsewhere', [toolEntry('e', LATER, '/work/orders-api/docs/notes.md')]);
    office.journal.rewrite('other', [
      toolEntry('o1', TEST_NOW, '/work/orders-api/docs/notes.md'),
      toolEntry('o2', LATER, '/work/orders-api/src/vat.ts'),
    ]);

    // Act
    const [preview] = await office.rewind.preview(taskId, first);
    const [, failure] = await office.rewind.rewind(taskId, first);

    // Assert
    expect({ preview, failure, restored: office.checkpoints.restored }).toEqual({
      preview: {
        files: ['docs/notes.md', 'src/vat.ts'],
        blockedBy: { taskId: 'other', title: 'Totals', file: 'src/vat.ts' },
      },
      failure: new InvalidRewindFailure(
        'Totals changed src/vat.ts since then: rewinding would undo its work.',
      ),
      restored: [],
    });
  });

  it('rewinds a task in its own worktree whatever other tasks did', async () => {
    // Arrange
    const office = testOffice({
      tasks: [
        aTask({
          status: 'idle',
          worktree: aWorktree(),
          checkpoints: [{ entryId: 'turn-1', at: TEST_NOW }],
        }),
        aTask({ id: 'other', status: 'idle', staffId: 'staff-9' }),
      ],
    });
    await office.tasksService.recover();
    await office.checkpoints.take(
      { floorId: 'floor-1', taskId: 'task-1' },
      '/work/.wt/task-1',
      'turn-1',
    );
    office.checkpoints.differing = ['src/vat.ts'];
    await office.journal.transcript('other');
    office.journal.rewrite('other', [toolEntry('o', LATER, '/work/.wt/task-1/src/vat.ts')]);

    // Act
    const [, failure] = await office.rewind.rewind('task-1', 'turn-1');

    // Assert
    expect({ failure, restored: office.checkpoints.restored }).toEqual({
      failure: undefined,
      restored: [
        { floorId: 'floor-1', taskId: 'task-1', folder: '/work/.wt/task-1', label: 'turn-1' },
      ],
    });
  });

  it('refuses a task that is gone, working, closed, a turn with no checkpoint and a floor that is gone', async () => {
    // Arrange
    const kept = [{ entryId: 'turn-1', at: TEST_NOW }];
    const office = testOffice({
      floors: [aFloor()],
      tasks: [
        aTask({ id: 'working', status: 'working', checkpoints: kept }),
        aTask({ id: 'closed', status: 'closed', checkpoints: kept }),
        aTask({ id: 'idle', status: 'idle' }),
        aTask({ id: 'lost', status: 'idle', floorId: 'gone', checkpoints: kept }),
      ],
    });
    await office.journal.load();

    // Act
    const failures = [
      (await office.rewind.preview('nobody', 'turn-1'))[1],
      (await office.rewind.preview('working', 'turn-1'))[1],
      (await office.rewind.preview('closed', 'turn-1'))[1],
      (await office.rewind.preview('idle', 'turn-1'))[1],
      (await office.rewind.preview('lost', 'turn-1'))[1],
      (await office.rewind.rewind('nobody', 'turn-1'))[1],
    ];

    // Assert
    expect(failures).toEqual([
      new TaskNotFoundFailure('nobody'),
      new InvalidRewindFailure('Stop the task before rewinding it.'),
      new InvalidRewindFailure('A closed task cannot be rewound.'),
      new InvalidRewindFailure('That turn has no checkpoint.'),
      new FloorNotFoundFailure('gone'),
      new TaskNotFoundFailure('nobody'),
    ]);
  });

  it('says when it cannot read the floor, the files or the conversation, and reads no other’s it cannot', async () => {
    // Arrange
    const { office, taskId, first } = await twoTurns();
    const broken = new StorageFailure('disk');

    // Act
    vi.spyOn(office.floors, 'get').mockResolvedValueOnce(Fail(broken));
    const floor = (await office.rewind.preview(taskId, first))[1];
    office.checkpoints.failing = true;
    const files = (await office.rewind.preview(taskId, first))[1];
    const restore = vi.spyOn(office.checkpoints, 'restore');
    office.checkpoints.failing = false;
    restore.mockResolvedValueOnce(Fail(new WorkspaceFailure('busy')));
    const restored = (await office.rewind.rewind(taskId, first))[1];
    vi.spyOn(office.journal, 'transcript').mockResolvedValueOnce(Fail(broken));
    const read = (await office.rewind.rewind(taskId, first))[1];
    office.journal.save(aTask({ id: 'other', status: 'idle', staffId: 'staff-9' }));
    vi.spyOn(office.journal, 'transcript').mockResolvedValueOnce(Fail(broken));
    const [unread] = await office.rewind.preview(taskId, first);

    // Assert
    expect([floor, files, restored, read, unread]).toEqual([
      broken,
      new WorkspaceFailure('That turn has no checkpoint.'),
      new WorkspaceFailure('busy'),
      broken,
      { files: [] },
    ]);
  });
});

function aWorktree() {
  return { repository: '/work/orders-api', path: '/work/.wt/task-1', branch: 'cubo/vat' };
}

function toolEntry(id: string, at: string, path: string) {
  return {
    kind: 'tool' as const,
    id,
    title: 'Edit',
    toolKind: 'edit' as const,
    status: 'completed' as const,
    diffs: [{ path, newText: '' }],
    locations: [],
    at,
  };
}
