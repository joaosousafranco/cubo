import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { TaskPanel } from './TaskPanel';
import { REPLAY_STEP_MS, TaskTurns } from './TaskTurns';

const AT = '2026-12-12T10:00:00.000Z';
const WORKTREE = {
  repository: '/work/api',
  path: '/work/api.worktrees/ada-1',
  branch: 'office/ada-1',
};

const tool = (id: string, title: string, path: string): TranscriptEntry => ({
  kind: 'tool',
  id,
  title,
  toolKind: 'edit',
  status: 'completed',
  diffs: [{ path, newText: 'x' }],
  locations: [],
  at: AT,
});

const ENTRIES: TranscriptEntry[] = [
  { kind: 'user', id: 'u1', text: 'Fix the VAT', at: AT },
  tool('t1', 'Edit vat.ts', 'src/vat.ts'),
  tool('t2', 'Edit totals.ts', 'src/totals.ts'),
  tool('t3', 'Edit vat.ts again', 'src/vat.ts'),
  { kind: 'agent', id: 'a1', text: 'Done', at: AT },
  { kind: 'user', id: 'u2', text: 'Thanks', at: AT },
];

async function renderTurns(task: TaskView, client = new FakeOfficeClient(), entries = ENTRIES) {
  client.transcripts[task.id] = entries;
  const rendered = renderWithOffice(<TaskPanel task={task} person={aPerson()} />, {
    client,
    snapshot: aSnapshot({ tasks: [task] }),
  });
  await rendered.user.click(screen.getByRole('radio', { name: 'Turns' }));
  return { ...rendered, client };
}

const turn = (number: number) => screen.getByRole('listitem', { name: `Turn ${number}` });

describe('TaskTurns', () => {
  it('shows each turn with its message, operations and files, offering rewind where a checkpoint was kept', async () => {
    // Act
    await renderTurns(aTask({ status: 'idle', checkpoints: [{ entryId: 'u1', at: AT }] }));

    // Assert
    expect({
      hint: screen.getByText(/as long as no other task on this floor/).textContent,
      first: within(await screen.findByRole('listitem', { name: 'Turn 1' })).getByText(
        '3 operations',
      ).textContent,
      files: within(turn(1)).getByText('2 files changed').textContent,
      buttons: within(turn(1))
        .getAllByRole('button')
        .map((button) => button.textContent),
      second: within(turn(2))
        .queryAllByRole('button')
        .map((button) => button.textContent),
      secondText: within(turn(2)).getByText('0 operations').textContent,
    }).toEqual({
      hint: expect.stringContaining('Rewind puts them and the conversation back'),
      first: '3 operations',
      files: '2 files changed',
      buttons: ['Replay', 'Rewind to here'],
      second: [],
      secondText: '0 operations',
    });
  });

  it('offers no rewind while the task works, says its worktree keeps it apart, and says when there are no turns', async () => {
    // Arrange
    const working = aTask({
      status: 'working',
      worktree: WORKTREE,
      checkpoints: [{ entryId: 'u1', at: AT }],
    });

    // Act
    const { unmount } = await renderTurns(working);
    const rewind = within(await screen.findByRole('listitem', { name: 'Turn 1' })).queryByRole(
      'button',
      {
        name: 'Rewind to here',
      },
    );
    const hint = screen.getByText(/Each turn keeps the files/).textContent;
    unmount();
    const copy = {
      taskId: 'task-1',
      source: '/work/orders-api',
      path: '/office/copies/task-1/files',
    };
    const inCopy = await renderTurns(aTask({ status: 'idle', copy }), new FakeOfficeClient(), []);
    const copyHint = screen.getByText(/Each turn keeps the files/).textContent;
    inCopy.unmount();
    await renderTurns(aTask({ status: 'idle' }), new FakeOfficeClient(), []);

    // Assert
    expect({
      rewind,
      hint,
      copyHint,
      none: (await screen.findByText('No turns yet.')).textContent,
    }).toEqual({
      rewind: null,
      hint: 'Each turn keeps the files as it left them. Rewind puts them and the conversation back.',
      copyHint:
        'Each turn keeps the files as it left them. Rewind puts them and the conversation back.',
      none: 'No turns yet.',
    });
  });

  it('replays a turn’s operations by hand and on its own, and closes', async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user } = await renderTurns(aTask({ status: 'idle' }));
    await user.click(
      within(await screen.findByRole('listitem', { name: 'Turn 1' })).getByRole('button', {
        name: 'Replay',
      }),
    );
    const replay = () => screen.getByRole('region', { name: 'Replay of turn 1' });
    const shown = () => [
      within(replay()).getByText(/^Operation \d of 3$/).textContent,
      within(replay()).getByText(/^Edit /).textContent,
    ];

    // Act
    const first = shown();
    await user.click(within(replay()).getByRole('button', { name: 'Next operation' }));
    const second = shown();
    await user.click(within(replay()).getByRole('button', { name: 'Previous operation' }));
    await user.click(within(replay()).getByRole('button', { name: 'Play' }));
    await act(() => vi.advanceTimersByTimeAsync(REPLAY_STEP_MS));
    const playing = shown();
    await user.click(within(replay()).getByRole('button', { name: 'Pause' }));
    await act(() => vi.advanceTimersByTimeAsync(REPLAY_STEP_MS));
    const paused = shown();
    await user.click(within(replay()).getByRole('button', { name: 'Play' }));
    await act(() => vi.advanceTimersByTimeAsync(REPLAY_STEP_MS * 3));
    const ended = [
      ...shown(),
      within(replay()).getByRole('button', { name: 'Play' }).hasAttribute('disabled'),
    ];
    await user.click(within(replay()).getByRole('button', { name: 'Close the replay' }));
    vi.useRealTimers();

    // Assert
    expect({ first, second, playing, paused, ended, closed: screen.queryByRole('region') }).toEqual(
      {
        first: ['Operation 1 of 3', 'Edit vat.ts'],
        second: ['Operation 2 of 3', 'Edit totals.ts'],
        playing: ['Operation 2 of 3', 'Edit totals.ts'],
        paused: ['Operation 2 of 3', 'Edit totals.ts'],
        ended: ['Operation 3 of 3', 'Edit vat.ts again', true],
        closed: null,
      },
    );
  });

  it('rewinds to a turn after showing the files it puts back', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['tasks.rewindPreview'] = Ok({ files: ['src/vat.ts', 'src/totals.ts'] });
    const { user } = await renderTurns(
      aTask({ status: 'stopped', checkpoints: [{ entryId: 'u1', at: AT }] }),
      client,
    );
    await user.click(
      within(await screen.findByRole('listitem', { name: 'Turn 1' })).getByRole('button', {
        name: 'Rewind to here',
      }),
    );
    const confirm = screen.getByRole('region', { name: 'Rewind to turn 1' });

    // Act
    const files = (await within(confirm).findByText('It puts back 2 files:')).textContent;
    await user.click(within(confirm).getByRole('button', { name: 'Rewind' }));

    // Assert
    expect({
      files,
      sent: client.commands.map((command) => [command.name, command.input]),
      closed: screen.queryByRole('region'),
    }).toEqual({
      files: 'It puts back 2 files:',
      sent: [
        ['tasks.rewindPreview', { taskId: 'task-1', entryId: 'u1' }],
        ['tasks.rewind', { taskId: 'task-1', entryId: 'u1' }],
      ],
      closed: null,
    });
  });

  it('refuses a rewind that would undo another task’s work, says when no file changed, and stays when it fails', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['tasks.rewindPreview'] = Ok({
      files: ['src/vat.ts'],
      blockedBy: { taskId: 'task-2', title: 'Totals', file: 'src/vat.ts' },
    });
    const task = aTask({ status: 'idle', checkpoints: [{ entryId: 'u1', at: AT }] });
    const { user } = await renderTurns(task, client);
    const open = async () =>
      user.click(
        within(await screen.findByRole('listitem', { name: 'Turn 1' })).getByRole('button', {
          name: 'Rewind to here',
        }),
      );

    // Act
    await open();
    const blocked = (await screen.findByRole('alert')).textContent;
    const disabled = screen.getByRole('button', { name: 'Rewind' }).hasAttribute('disabled');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    client.commandResults['tasks.rewindPreview'] = Ok({ files: [] });
    client.commandResults['tasks.rewind'] = Fail(
      new OfficeFailure({ name: 'InvalidRewindFailure', message: 'No.' }),
    );
    await open();
    const none = (await screen.findByText(/No file changed since that turn/)).textContent;
    await user.click(screen.getByRole('button', { name: 'Rewind' }));

    // Assert
    expect({
      blocked,
      disabled,
      none,
      still: screen.getByRole('button', { name: 'Rewind' }).hasAttribute('disabled'),
    }).toEqual({
      blocked: 'Totals changed src/vat.ts since then: rewinding would undo its work.',
      disabled: true,
      none: 'No file changed since that turn: only the conversation goes back.',
      still: false,
    });
  });

  it('loads the conversation itself when it opens first', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.transcripts['task-1'] = ENTRIES;

    // Act
    renderWithOffice(<TaskTurns task={aTask({ status: 'idle' })} />, {
      client,
      snapshot: aSnapshot(),
    });

    // Assert
    expect((await screen.findByRole('listitem', { name: 'Turn 2' })).textContent).toContain(
      'Thanks',
    );
  });

  it('drops a preview that comes back once the confirmation is gone', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    let answer: () => void = () => undefined;
    const command = client.command.bind(client);
    client.command = (name, input) =>
      name === 'tasks.rewindPreview'
        ? new Promise((resolve) => {
            answer = () => resolve(Ok({ files: ['a.ts'] }));
          })
        : command(name, input);
    const { user } = await renderTurns(
      aTask({ status: 'idle', checkpoints: [{ entryId: 'u1', at: AT }] }),
      client,
    );
    await user.click(
      within(await screen.findByRole('listitem', { name: 'Turn 1' })).getByRole('button', {
        name: 'Rewind to here',
      }),
    );

    // Act
    const checking = screen.getByText('Looking at what changed since…').textContent;
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => answer());

    // Assert
    expect({ checking, file: screen.queryByText('a.ts') }).toEqual({
      checking: 'Looking at what changed since…',
      file: null,
    });
  });
});
