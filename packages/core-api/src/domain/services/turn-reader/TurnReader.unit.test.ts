import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor, aStaffMember, aTask } from '../../../../test/builders';
import { anAutomation } from '../../../../test/EventTesting';
import { TestModels } from '../../../../test/TestModels';
import { answerOracle, flush, testOffice } from '../../../../test/TestOffice';
import { FixedClock, TEST_NOW } from '../../../../test/TestSystem';
import { OracleFailure } from '../../models/OracleFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import type { OfficeOracle } from '../office-oracle/OfficeOracle';
import { TurnReader } from './TurnReader';

const models = new TestModels();

const ASKS = 'Done the first part.\n\nShall I also update the docs?';

async function office(
  tasks: Task[] = [aTask({ status: 'idle', turns: 1 })],
  reply: string | undefined = ASKS,
) {
  const built = testOffice({ tasks });
  await built.journal.load();
  built.journal.addEntry('task-1', { kind: 'user', text: 'Fix the bug' });
  if (reply) built.journal.addEntry('task-1', { kind: 'agent', text: reply });
  return built;
}

describe('TurnReader', () => {
  it('marks an idle task as needing the user’s reply, with the questions its reply asks', async () => {
    // Arrange
    const built = await office();

    // Act
    const reading = built.reader.read(built.journal.get('task-1')!);
    await answerOracle(built, 'ask: Update the docs too? | Yes, all | Only the README');
    await reading;

    // Assert
    expect({
      asked: built.oracleRuntime.sessions[0]?.prompts[0]?.includes('Shall I also update the docs?'),
      needsReply: built.journal.get('task-1')?.needsReply,
      folder: built.oracleRuntime.requests[0]?.cwd,
    }).toEqual({
      asked: true,
      needsReply: [{ text: 'Update the docs too?', options: ['Yes, all', 'Only the README'] }],
      folder: '/work/orders-api',
    });
  });

  it.each([
    [
      'a task with a worktree',
      aTask({
        status: 'idle',
        turns: 1,
        worktree: { repository: '/work/orders-api', path: '/work/trees/fix', branch: 'fix' },
      }),
      '/work/trees/fix',
    ],
    ['a task without its own folder', aTask({ status: 'idle', turns: 1 }), '/work/orders-api'],
  ])('reads the reply of %s in the right folder', async (_name, task, folder) => {
    // Arrange
    const built = testOffice({ tasks: [task], folders: ['/work/orders-api', '/work/trees/fix'] });
    await built.journal.load();
    built.journal.addEntry('task-1', { kind: 'user', text: 'Fix the bug' });
    built.journal.addEntry('task-1', { kind: 'agent', text: ASKS });

    // Act
    const reading = built.reader.read(built.journal.get('task-1')!);
    await answerOracle(built, 'ask: Update the docs too?');
    await reading;

    // Assert
    expect(built.oracleRuntime.requests[0]?.cwd).toBe(folder);
  });

  it('lets the floor’s lead answer first, and sends its answer to the person instead of asking the user', async () => {
    // Arrange
    const built = testOffice({
      tasks: [aTask({ status: 'idle', turns: 1 })],
      floors: [aFloor({ lead: { staffId: 'staff-2', since: TEST_NOW } })],
      staff: [aStaffMember(), aStaffMember({ id: 'staff-2', name: 'Marta' })],
    });
    await built.journal.load();
    built.journal.addEntry('task-1', { kind: 'user', text: 'Fix the bug' });
    built.journal.addEntry('task-1', { kind: 'agent', text: ASKS });

    // Act
    const reading = built.reader.read(built.journal.get('task-1')!);
    await answerOracle(built, 'ask: Update the docs too?');
    await answerOracle(built, 'answer: 1 | Only the README');
    await reading;
    await flush();

    // Assert
    expect({
      needsReply: built.journal.get('task-1')?.needsReply,
      sent: built.runtime.sessions[0]?.prompts.at(-1),
      log: built.lead.list().map((entry) => entry.kind),
    }).toEqual({
      needsReply: undefined,
      sent: expect.stringContaining(
        '[Marta, the floor lead, answers your questions]\n1. Update the docs too?\n   → Only the README',
      ),
      log: ['answered'],
    });
  });

  it.each([
    ['an automation that starts on events', [anAutomation({}, { turns: 1 })]],
    [
      'a task an automation that starts on events gave',
      [
        anAutomation({}, { id: 'automation', status: 'closed' }),
        aTask({ status: 'idle', turns: 1, startedFrom: 'automation' }),
      ],
    ],
  ])(
    'does not let the floor’s lead answer %s: its questions are the user’s',
    async (_name, tasks) => {
      // Arrange
      const built = testOffice({
        tasks,
        floors: [aFloor({ lead: { staffId: 'staff-2', since: TEST_NOW } })],
        staff: [aStaffMember(), aStaffMember({ id: 'staff-2', name: 'Marta' })],
      });
      await built.journal.load();
      built.journal.addEntry('task-1', { kind: 'user', text: 'Triage the issue' });
      built.journal.addEntry('task-1', { kind: 'agent', text: ASKS });

      // Act
      const reading = built.reader.read(built.journal.get('task-1')!);
      await answerOracle(built, 'ask: Update the docs too?');
      await reading;
      await flush();

      // Assert
      expect({
        needsReply: built.journal.get('task-1')?.needsReply,
        oracleSessions: built.oracleRuntime.sessions.length,
        log: built.lead.list().map((entry) => entry.kind),
      }).toEqual({
        needsReply: [{ text: 'Update the docs too?', options: [] }],
        oracleSessions: 1,
        log: [],
      });
    },
  );

  it('leaves the task as it is when the reply asks nothing', async () => {
    // Arrange
    const built = await office();
    const before = built.journal.get('task-1');

    // Act
    const reading = built.reader.read(before!);
    await answerOracle(built, 'none');
    await reading;

    // Assert
    expect(built.journal.get('task-1')).toBe(before);
  });

  it('drops a reading the task has moved past', async () => {
    // Arrange
    const built = await office();

    // Act
    const reading = built.reader.read(built.journal.get('task-1')!);
    built.journal.save(aTask({ status: 'working', turns: 2 }));
    await answerOracle(built, 'ask: Update the docs too?');
    await reading;

    // Assert
    expect(built.journal.get('task-1')?.needsReply).toBeUndefined();
  });

  it.each([
    ['a sub-task', [aTask({ status: 'idle', parentTaskId: 'task-0' })], ASKS],
    [
      'a task whose colleagues still work for it',
      [
        aTask({ status: 'idle' }),
        aTask({ id: 'sub-1', status: 'working', parentTaskId: 'task-1' }),
      ],
      ASKS,
    ],
    ['a turn without a reply', [aTask({ status: 'idle' })], ''],
  ])('reads nothing of %s', async (_, tasks, reply) => {
    // Arrange
    const built = await office(tasks, reply);

    // Act
    await built.reader.read(built.journal.get('task-1')!);

    // Assert
    expect(built.oracleRuntime.sessions).toHaveLength(0);
  });

  it('reads nothing more when the office cannot ask its model, or the transcript cannot be read', async () => {
    // Arrange
    const built = await office();
    const failing = new TurnReader(
      built.journal,
      mock<OfficeOracle>({
        askInLine: vi.fn().mockResolvedValue(Fail(new OracleFailure('no harness'))),
      }),
      new FixedClock(),
      built.lead,
      built.tasksService,
      models.taskLifecycle,
      models.turnReading,
      models.permissionPolicy,
    );
    const unread = new TurnReader(
      built.journal,
      mock<OfficeOracle>({ askInLine: vi.fn().mockResolvedValue(Ok('ask: Q?')) }),
      new FixedClock(),
      built.lead,
      built.tasksService,
      models.taskLifecycle,
      models.turnReading,
      models.permissionPolicy,
    );
    vi.spyOn(built.journal, 'transcript').mockResolvedValueOnce(Fail(new StorageFailure('disk')));

    // Act
    await unread.read(built.journal.get('task-1')!);
    await failing.read(built.journal.get('task-1')!);

    // Assert
    expect(built.journal.get('task-1')?.needsReply).toBeUndefined();
  });
});
