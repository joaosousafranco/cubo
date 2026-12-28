import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aFloor } from '../../../../test/builders';
import { FakePseudoTerminals } from '../../../../test/FakePseudoTerminals';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds } from '../../../../test/TestSystem';
import { CommandNotAllowedFailure } from '../../models/CommandNotAllowedFailure';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { LimitRefusedFailure } from '../../models/LimitRefusedFailure';
import { TerminalNotFoundFailure } from '../../models/TerminalNotFoundFailure';
import { FloorTerminals } from '../floor-terminals/FloorTerminals';
import type { PermissionDesk } from '../permission-desk/PermissionDesk';
import { TaskTerminals } from './TaskTerminals';

const models = new TestModels();

const OWNER = {
  floorId: 'floor-1',
  taskId: 'task-1',
  name: 'Ada',
  cwd: '/work/orders-api.worktrees/ada',
};

/** Floor terminals whose output is there at once, unbatched. */
class UnbatchedTerminals extends FloorTerminals {
  protected override readonly batchMs = 0;
}

function setup(
  checkCommand: PermissionDesk['checkCommand'] = async () => Ok(undefined),
  commandToStart: PermissionDesk['commandToStart'] = async () => Ok('go'),
  commandStarted: PermissionDesk['commandStarted'] = () => undefined,
) {
  const ptys = new FakePseudoTerminals();
  const floors = new InMemoryRepository<Floor>([aFloor()]);
  const terminals = new UnbatchedTerminals(
    floors,
    ptys,
    new RecordingEvents(),
    new SequentialIds(),
    new FixedClock(),
    models.terminal,
  );
  const permissions = mock<PermissionDesk>({ checkCommand, commandToStart, commandStarted });
  const tasks = new TaskTerminals(terminals, permissions);
  return { ptys, terminals, tasks, permissions, agent: tasks.forTask(OWNER) };
}

describe('TaskTerminals', () => {
  it.each([
    ['all of it without a limit', 'abc', undefined, { output: 'abc', truncated: false }],
    ['all of it within the limit', 'abc', 3, { output: 'abc', truncated: false }],
    ['the newest bytes, whole characters only', 'aé€', 4, { output: '€', truncated: true }],
  ])('gives %s of what a command printed', async (_, text, limit, kept) => {
    // Arrange
    const { ptys, agent } = setup();
    const [id] = await agent.create({
      command: 'npm',
      args: [],
      env: {},
      words: {},
      ...(limit === undefined ? {} : { outputByteLimit: limit }),
    });
    ptys.last.print(text);
    await new Promise((resolve) => setTimeout(resolve, 1));

    // Act
    const [output] = agent.output(id!);

    // Assert
    expect(output).toEqual({ ...kept, exited: false });
  });

  it('runs an agent’s command in a tab of its floor, opened by the agent, in its folder unless it names one', async () => {
    // Arrange
    const { ptys, terminals, agent } = setup();

    // Act
    const [first] = await agent.create({
      command: 'npm',
      args: ['test'],
      env: { CI: '1' },
      words: {},
    });
    await agent.create({ command: 'ls', args: [], env: {}, words: {}, cwd: '/tmp' });

    // Assert
    expect({
      first,
      openedBy: terminals.list('floor-1')[0]!.openedBy,
      spawned: ptys.spawned.map((pty) => pty.options),
    }).toEqual({
      first: 'tab-1',
      openedBy: { kind: 'agent', taskId: 'task-1', name: 'Ada' },
      spawned: [
        {
          cwd: OWNER.cwd,
          cols: 100,
          rows: 30,
          command: { file: 'npm', args: ['test'], env: { CI: '1' } },
        },
        { cwd: '/tmp', cols: 100, rows: 30, command: { file: 'ls', args: [], env: {} } },
      ],
    });
  });

  it('gives the output within its limit, and how the command ended once it has', async () => {
    // Arrange
    const { ptys, agent } = setup();
    const [id] = await agent.create({
      command: 'npm',
      args: ['test'],
      env: {},
      words: {},
      outputByteLimit: 4,
    });
    ptys.last.print('passed');
    await new Promise((resolve) => setTimeout(resolve, 1));

    // Act
    const running = agent.output(id!)[0];
    ptys.last.exit(2);
    const ended = agent.output(id!)[0];
    const exit = (await agent.waitForExit(id!))[0];

    // Assert
    expect({ running, ended, exit }).toEqual({
      running: { output: 'ssed', truncated: true, exited: false },
      ended: { output: 'ssed', truncated: true, exited: true, exitCode: 2 },
      exit: { exitCode: 2 },
    });
  });

  it('kills and releases what it opened, keeping the tab, even one the user closed', async () => {
    // Arrange
    const { ptys, terminals, agent } = setup();
    const [killed] = await agent.create({ command: 'sleep', args: ['9'], env: {}, words: {} });
    const [released] = await agent.create({ command: 'sleep', args: ['9'], env: {}, words: {} });
    const [closed] = await agent.create({ command: 'sleep', args: ['9'], env: {}, words: {} });
    terminals.close(closed!);

    // Act
    const results = [agent.kill(killed!), agent.release(released!), agent.release(closed!)];
    const afterRelease = agent.output(released!)[1];

    // Assert
    expect({
      results: results.map(([, failure]) => failure),
      killed: ptys.spawned.map((pty) => pty.killed),
      tabs: terminals.list('floor-1').length,
      afterRelease,
    }).toEqual({
      results: [undefined, undefined, undefined],
      killed: [true, true, true],
      tabs: 2,
      afterRelease: new TerminalNotFoundFailure(released!),
    });
  });

  it('reaches only the terminals it opened', async () => {
    // Arrange
    const { terminals, agent } = setup();
    const [yours] = await terminals.start('floor-1', { kind: 'you' });

    // Act
    const failures = [
      agent.output(yours!.id)[1],
      (await agent.waitForExit(yours!.id))[1],
      agent.kill(yours!.id)[1],
      agent.release(yours!.id)[1],
    ];

    // Assert
    expect(failures).toEqual(new Array(4).fill(new TerminalNotFoundFailure(yours!.id)));
  });

  it('asks the limits about the command as it would run, and starts nothing they refuse', async () => {
    // Arrange
    const checkCommand = vi.fn(async () => Fail(new LimitRefusedFailure('Never force-push')));
    const { ptys, terminals, agent } = setup(checkCommand);

    // Act
    const [, failure] = await agent.create({
      command: 'git',
      args: ['push', '--force'],
      env: {},
      words: { command: 'git', commandContext: ['git push --force'] },
    });

    // Assert
    expect({
      failure,
      asked: checkCommand.mock.calls,
      tabs: terminals.list(),
      spawned: ptys.spawned,
    }).toEqual({
      failure: new LimitRefusedFailure('Never force-push'),
      asked: [
        [
          'task-1',
          {
            title: 'git push --force',
            command: 'git',
            commandContext: ['git push --force'],
            env: {},
          },
        ],
      ],
      tabs: [],
      spawned: [],
    });
  });

  it('starts a command only once it may, asking about the folder and environment it would run with', async () => {
    // Arrange
    const commandToStart = vi.fn<PermissionDesk['commandToStart']>(async () =>
      Fail(new CommandNotAllowedFailure('denied')),
    );
    const { ptys, agent } = setup(undefined, commandToStart);

    // Act
    const [, failure] = await agent.create({
      command: 'npm',
      args: ['test'],
      env: { CI: '1' },
      words: {},
    });

    // Assert
    expect({ failure, asked: commandToStart.mock.calls, spawned: ptys.spawned }).toEqual({
      failure: new CommandNotAllowedFailure('denied'),
      asked: [
        [
          'task-1',
          {
            command: 'npm',
            args: ['test'],
            env: { CI: '1' },
            cwd: OWNER.cwd,
            taskFolder: OWNER.cwd,
          },
        ],
      ],
      spawned: [],
    });
  });

  it('tells the desk of a command once it has started, and of none that did not', async () => {
    // Arrange
    const commandStarted = vi.fn();
    const { terminals, permissions, agent } = setup(undefined, undefined, commandStarted);
    const lost = new TaskTerminals(terminals, permissions).forTask({ ...OWNER, floorId: 'gone' });
    const run = { command: 'git', args: ['push'], env: {}, words: {} };

    // Act
    await lost.create(run);
    await agent.create(run);

    // Assert
    expect(commandStarted.mock.calls).toEqual([
      [
        'task-1',
        { command: 'git', args: ['push'], env: {}, cwd: OWNER.cwd, taskFolder: OWNER.cwd },
        'go',
      ],
    ]);
  });

  it('hands the desk the lines a Windows shell would run, for the dial', async () => {
    // Arrange
    const commandStarted = vi.fn();
    const { agent } = setup(undefined, undefined, commandStarted);
    const words = { caretless: ['git push'] };

    // Act
    await agent.create({ command: 'g^it', args: ['push'], env: {}, words });

    // Assert
    expect(commandStarted.mock.calls[0]?.[1]).toEqual(
      expect.objectContaining({ caretless: ['git push'] }),
    );
  });

  it('says so when the tab cannot open, and when the user closed it before reading', async () => {
    // Arrange
    const { terminals, permissions } = setup();
    const lost = new TaskTerminals(terminals, permissions).forTask({ ...OWNER, floorId: 'gone' });
    const { terminals: own, agent } = setup();
    const [id] = await agent.create({ command: 'ls', args: [], env: {}, words: {} });
    own.close(id!);

    // Act
    const [, openFailure] = await lost.create({ command: 'ls', args: [], env: {}, words: {} });
    const [, readFailure] = agent.output(id!);

    // Assert
    expect([openFailure, readFailure]).toEqual([
      new FloorNotFoundFailure('gone'),
      new TerminalNotFoundFailure(id!),
    ]);
  });

  it('is busy while a command its agent started runs, and not for the user’s tabs or other tasks', async () => {
    // Arrange
    const { ptys, terminals, tasks, agent } = setup();
    await terminals.start('floor-1', { kind: 'you' });
    await agent.create({ command: 'npm', args: ['test'], env: {}, words: {} });
    const before = [tasks.busy('task-1'), tasks.busy('task-2')];

    // Act
    ptys.last.exit(0);
    await new Promise((resolve) => setTimeout(resolve, 1));

    // Assert
    expect({ before, after: tasks.busy('task-1') }).toEqual({
      before: [true, false],
      after: false,
    });
  });
});
