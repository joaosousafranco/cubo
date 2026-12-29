import { mock } from '@jsfsi-core/ts-crossplatform';
import { aFloor } from '../../../../test/builders';
import { FakePseudoTerminals } from '../../../../test/FakePseudoTerminals';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds } from '../../../../test/TestSystem';
import type { Floor } from '../../../domain/models/Floor';
import { FloorTerminals, QUIET_MS } from '../../../domain/services/floor-terminals/FloorTerminals';
import type {
  LiveAction,
  TaskTerminalAccess,
} from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import type { OfficeTool } from '../office-tool/OfficeTool';
import { SCREEN_CHARS, SCREEN_CUT, TerminalTools } from './TerminalTools';

const models = new TestModels();

const SEAT = { floorId: 'floor-1', name: 'Ada', cwd: '/work/orders-api.worktrees/fix' };
const CALLER = { taskId: 'task-1' };
const MINE = { kind: 'agent', taskId: 'task-1', name: 'Ada' } as const;
const THEIRS = { kind: 'agent', taskId: 'task-2', name: 'Grace' } as const;
const USERS = { kind: 'you' } as const;
const USERS_TAB = "That tab is the user's; open your own with terminal_open.";
const OTHERS_TAB = 'That tab was opened by another task; open your own with terminal_open.';

function setup({ seated = true, allow = true, limit = '', unasked = '' } = {}) {
  const floors = new InMemoryRepository<Floor>([aFloor()]);
  const ptys = new FakePseudoTerminals();
  const terminals = new FloorTerminals(
    floors,
    ptys,
    new RecordingEvents(),
    new SequentialIds(),
    new FixedClock(),
    models.terminal,
  );
  const asked: { taskId: string; title: string; detail: string }[] = [];
  const live: (LiveAction | undefined)[] = [];
  const access = mock<TaskTerminalAccess>({
    seat: async () => (seated ? SEAT : undefined),
    decide: async (taskId: string, title: string, detail: string, action?: LiveAction) => {
      live.push(action);
      asked.push({ taskId, title, detail });
      return { allowed: allow, ...(limit ? { limit } : {}), ...(unasked ? { unasked } : {}) };
    },
  });
  const tools = new Map(
    new TerminalTools(terminals, access).tools().map((tool) => [tool.name, tool] as const),
  );
  const tool = (name: string): OfficeTool => {
    const found = tools.get(name);
    if (!found) throw new Error(`No tool ${name}`);
    return found;
  };
  return { terminals, ptys, asked, live, tool, names: [...tools.keys()] };
}

const describeTabs: TerminalTools['describeTabs'] = (tabs) =>
  new TerminalTools(mock<FloorTerminals>(), mock<TaskTerminalAccess>()).describeTabs(tabs);

describe('describeTabs', () => {
  it('says how to open a tab when there is none', () => {
    // Act
    const text = describeTabs([]);

    // Assert
    expect(text).toBe('No terminal tabs are open on this floor. Open one with terminal_open.');
  });

  it('lists each tab with who opened it and whether it runs', () => {
    // Arrange
    const base = { id: 't', floorId: 'floor-1', title: 'bash', createdAt: 'now' };

    // Act
    const text = describeTabs([
      { ...base, number: 1, openedBy: { kind: 'you' }, status: 'running' },
      {
        ...base,
        number: 2,
        openedBy: { kind: 'agent', taskId: 'x', name: 'Ada' },
        status: 'exited',
        exitCode: 1,
      },
      { ...base, number: 3, openedBy: { kind: 'you' }, status: 'exited' },
    ]);

    // Assert
    expect(text).toBe(
      [
        'Terminal tabs on this floor:',
        '1. bash, opened by the user (off limits to you), running',
        '2. bash, opened by Ada, ended (exit 1)',
        '3. bash, opened by the user (off limits to you), ended (exit ?)',
      ].join('\n'),
    );
  });
});

describe('TerminalTools', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('offers the floor terminal tools', () => {
    // Act
    const { names } = setup();

    // Assert
    expect(names).toEqual([
      'terminal_list',
      'terminal_open',
      'terminal_run',
      'terminal_read',
      'terminal_send_keys',
      'terminal_close',
    ]);
  });

  it('opens a tab in the agent’s folder once the user allows it, and lists it', async () => {
    // Arrange
    const { tool, ptys, asked } = setup();

    // Act
    const opened = await tool('terminal_open').call(CALLER, {});
    const listed = await tool('terminal_list').call(CALLER, {});

    // Assert
    expect({ opened, listed, cwd: ptys.last.options.cwd, asked }).toEqual({
      opened: { text: 'Opened tab 1 in /work/orders-api.worktrees/fix.', isError: false },
      listed: {
        text: 'Terminal tabs on this floor:\n1. orders-api, opened by Ada, running',
        isError: false,
      },
      cwd: SEAT.cwd,
      asked: [{ taskId: 'task-1', title: 'Open a terminal tab', detail: SEAT.cwd }],
    });
  });

  it('runs a command and answers what it printed', async () => {
    // Arrange
    const { tool, terminals, ptys, asked } = setup();
    await terminals.start('floor-1', MINE);
    const running = tool('terminal_run').call(CALLER, { tab: 1, command: 'npm test', wait: 5 });
    await vi.advanceTimersByTimeAsync(0);
    ptys.last.print('passed\r\n');

    // Act
    await vi.advanceTimersByTimeAsync(QUIET_MS);

    // Assert
    expect([await running, ptys.last.written, asked[0]?.detail]).toEqual([
      { text: 'passed\n', isError: false },
      ['npm test\r'],
      'npm test',
    ]);
  });

  it('runs with the usual wait and says when nothing was printed', async () => {
    // Arrange
    const { tool, terminals } = setup();
    await terminals.start('floor-1', MINE);

    // Act
    const running = tool('terminal_run').call(CALLER, { tab: 1, command: 'true' });
    await vi.advanceTimersByTimeAsync(QUIET_MS);

    // Assert
    expect(await running).toEqual({ text: '(no output)', isError: false });
  });

  it('reads a tab and says when its shell has ended', async () => {
    // Arrange
    const { tool, terminals, ptys } = setup();
    await terminals.start('floor-1', MINE);
    ptys.last.print('a\r\nb\r\nc\r\n');
    ptys.last.exit(0);

    // Act
    const read = await tool('terminal_read').call(CALLER, { tab: 1, lines: 2 });

    // Assert
    expect(read).toEqual({ text: 'b\nc\n[The shell has ended.]', isError: false });
  });

  it('reads the usual number of lines without approval', async () => {
    // Arrange
    const { tool, terminals, ptys, asked } = setup({ allow: false });
    await terminals.start('floor-1', MINE);
    ptys.last.print('log');

    // Act
    const read = await tool('terminal_read').call(CALLER, { tab: 1 });

    // Assert
    expect([read, asked]).toEqual([{ text: 'log', isError: false }, []]);
  });

  it('sends keys and closes a tab', async () => {
    // Arrange
    const { tool, terminals, ptys } = setup();
    await terminals.start('floor-1', MINE);

    // Act
    const sent = await tool('terminal_send_keys').call(CALLER, { tab: 1, keys: '{ctrl-c}' });
    const closed = await tool('terminal_close').call(CALLER, { tab: 1 });

    // Assert
    expect([sent, closed, ptys.last.written, ptys.last.killed]).toEqual([
      { text: 'Typed into tab 1.', isError: false },
      { text: 'Closed tab 1.', isError: false },
      ['\u0003'],
      true,
    ]);
  });

  it('says why nobody was asked, when that is why it did not run', async () => {
    // Arrange
    const { tool, ptys } = setup({ allow: false, unasked: 'Too many already wait.' });

    // Act
    const reply = await tool('terminal_open').call(CALLER, {});

    // Assert
    expect([reply, ptys.spawned.length]).toEqual([
      { text: 'Too many already wait.', isError: true },
      0,
    ]);
  });

  it.each([
    ['terminal_open', {}],
    ['terminal_run', { tab: 1, command: 'rm -rf build' }],
    ['terminal_send_keys', { tab: 1, keys: 'y{enter}' }],
    ['terminal_close', { tab: 1 }],
  ])('does nothing in %s when the user does not allow it', async (name, input) => {
    // Arrange
    const { tool, terminals, ptys } = setup({ allow: false });
    await terminals.start('floor-1', MINE);

    // Act
    const reply = await tool(name).call(CALLER, input);

    // Assert
    expect([reply, ptys.spawned.length, ptys.last.written, terminals.list().length]).toEqual([
      { text: 'The user did not allow it. Do not try again unless they ask.', isError: true },
      1,
      [],
      1,
    ]);
  });

  it.each([
    ['terminal_run', { tab: 1, command: 'sudo ls' }],
    ['terminal_read', { tab: 1 }],
    ['terminal_send_keys', { tab: 1, keys: 'sudo ls{enter}' }],
    ['terminal_close', { tab: 1 }],
  ])(
    'refuses %s on a tab the user opened, without asking and without touching it',
    async (name, input) => {
      // Arrange
      const { tool, terminals, ptys, asked } = setup();
      await terminals.start('floor-1', USERS);
      ptys.last.print('secret');

      // Act
      const reply = await tool(name).call(CALLER, input);

      // Assert
      expect([reply, ptys.last.written, ptys.last.killed, terminals.list().length, asked]).toEqual([
        { text: USERS_TAB, isError: true },
        [],
        false,
        1,
        [],
      ]);
    },
  );

  it.each([
    ['terminal_run', { tab: 1, command: 'sudo ls' }],
    ['terminal_send_keys', { tab: 1, keys: 'sudo ls{enter}' }],
  ])('refuses %s on a user tab even when the run mode allows everything', async (name, input) => {
    // Arrange
    const { tool, terminals, ptys, asked } = setup({ allow: true });
    await terminals.start('floor-1', USERS);

    // Act
    const reply = await tool(name).call(CALLER, input);

    // Assert
    expect([reply, ptys.last.written, asked]).toEqual([{ text: USERS_TAB, isError: true }, [], []]);
  });

  it.each([
    ['terminal_run', { tab: 1, command: 'ls' }],
    ['terminal_read', { tab: 1 }],
    ['terminal_send_keys', { tab: 1, keys: 'q' }],
    ['terminal_close', { tab: 1 }],
  ])(
    'refuses %s on a tab another task opened, without asking and without touching it',
    async (name, input) => {
      // Arrange
      const { tool, terminals, ptys, asked } = setup();
      await terminals.start('floor-1', THEIRS);

      // Act
      const reply = await tool(name).call(CALLER, input);

      // Assert
      expect([reply, ptys.last.written, ptys.last.killed, terminals.list().length, asked]).toEqual([
        { text: OTHERS_TAB, isError: true },
        [],
        false,
        1,
        [],
      ]);
    },
  );

  it('lets an agent use its own tab beside a user tab', async () => {
    // Arrange
    const { tool, terminals, ptys } = setup();
    await terminals.start('floor-1', USERS);
    await terminals.start('floor-1', MINE);

    // Act
    const sent = await tool('terminal_send_keys').call(CALLER, { tab: 2, keys: 'q' });

    // Assert
    expect([sent, ptys.spawned.length, ptys.last.written]).toEqual([
      { text: 'Typed into tab 2.', isError: false },
      2,
      ['q'],
    ]);
  });

  it.each([
    ['terminal_run', { tab: 4, command: 'ls' }],
    ['terminal_read', { tab: 4 }],
    ['terminal_send_keys', { tab: 4, keys: 'q' }],
    ['terminal_close', { tab: 4 }],
  ])('refuses %s for a tab that is not open', async (name, input) => {
    // Arrange
    const { tool } = setup();

    // Act
    const reply = await tool(name).call(CALLER, input);

    // Assert
    expect(reply).toEqual({ text: 'There is no tab 4. See terminal_list.', isError: true });
  });

  it.each([
    ['terminal_list', {}],
    ['terminal_open', {}],
    ['terminal_read', { tab: 1 }],
  ])('refuses %s for a task without a floor', async (name, input) => {
    // Arrange
    const { tool } = setup({ seated: false });

    // Act
    const reply = await tool(name).call(CALLER, input);

    // Assert
    expect(reply).toEqual({ text: 'This task has no floor terminal.', isError: true });
  });

  it('says when the shell would not start', async () => {
    // Arrange
    const { tool, ptys } = setup();
    ptys.failing = 'no pty';

    // Act
    const reply = await tool('terminal_open').call(CALLER, {});

    // Assert
    expect(reply).toEqual({ text: 'The terminal could not start a shell.', isError: true });
  });

  it.each([
    ['terminal_run', { tab: 1, command: 'ls' }],
    ['terminal_read', { tab: 1 }],
    ['terminal_send_keys', { tab: 1, keys: 'q' }],
    ['terminal_close', { tab: 1 }],
  ])('says so in %s when the tab closed while the user was asked', async (name, input) => {
    // Arrange
    const floors = new InMemoryRepository<Floor>([aFloor()]);
    const terminals = new FloorTerminals(
      floors,
      new FakePseudoTerminals(),
      new RecordingEvents(),
      new SequentialIds(),
      new FixedClock(),
      models.terminal,
    );
    await terminals.start('floor-1', MINE);
    const tools = new TerminalTools(
      closingTerminals(terminals),
      mock<TaskTerminalAccess>({
        seat: async () => SEAT,
        decide: async () => {
          terminals.close('tab-1');
          return { allowed: true };
        },
      }),
    ).tools();

    // Act
    const reply = await tools.find((tool) => tool.name === name)?.call(CALLER, input);

    // Assert
    expect(reply).toEqual({
      text: 'That tab was closed meanwhile. See terminal_list.',
      isError: true,
    });
  });
});

describe('TerminalTools, a screen that cannot be read', () => {
  it('tells the reviewer that part of it is missing', async () => {
    // Arrange
    const terminals = new FloorTerminals(
      new InMemoryRepository<Floor>([aFloor()]),
      new FakePseudoTerminals(),
      new RecordingEvents(),
      new SequentialIds(),
      new FixedClock(),
      models.terminal,
    );
    await terminals.start('floor-1', MINE);
    const live: LiveAction[] = [];
    const tools = new TerminalTools(
      closingTerminals(terminals),
      mock<TaskTerminalAccess>({
        seat: async () => SEAT,
        decide: async (_taskId: string, _title: string, _detail: string, action?: LiveAction) => {
          live.push(action!);
          return { allowed: false };
        },
      }),
    ).tools();

    // Act
    await tools
      .find((tool) => tool.name === 'terminal_send_keys')
      ?.call(CALLER, {
        tab: 1,
        keys: 'y',
      });

    // Assert
    expect(live).toEqual([
      {
        tool: 'terminal_send_keys',
        input: { folder: SEAT.cwd, tabTitle: 'orders-api', running: true, keys: 'y' },
        unread: true,
        again: expect.any(Function),
      },
    ]);
  });
});

describe('TerminalTools, what a tab shows when it is read again', () => {
  const sent = async () => {
    const office = setup();
    await office.terminals.start('floor-1', MINE);
    office.ptys.last.print('one');
    await office.tool('terminal_send_keys').call(CALLER, { tab: 1, keys: 'y' });
    return office;
  };

  it('reads the screen as it is now', async () => {
    // Arrange
    const { ptys, live } = await sent();
    ptys.last.print(' two');

    // Act
    const now = live[0]!.again!();

    // Assert
    expect(now).toMatchObject({
      tool: 'terminal_send_keys',
      input: { screen: 'one two', keys: 'y' },
    });
  });

  it('says a tab that is gone could not be read', async () => {
    // Arrange
    const { terminals, live } = await sent();
    terminals.close('tab-1');

    // Act
    const now = live[0]!.again!();

    // Assert
    expect(now).toMatchObject({ input: { running: false }, unread: true });
    expect(now.input).not.toHaveProperty('screen');
  });
});

/** The terminals as the tools see them, with a read that finds the tab closed too. */
function closingTerminals(terminals: FloorTerminals) {
  return mock<FloorTerminals>({
    list: terminals.list.bind(terminals),
    start: terminals.start.bind(terminals),
    numbered: terminals.numbered.bind(terminals),
    run: terminals.run.bind(terminals),
    read: (tabId: string, lines?: number) => {
      terminals.close(tabId);
      return terminals.read(tabId, lines);
    },
    sendKeys: terminals.sendKeys.bind(terminals),
    close: terminals.close.bind(terminals),
  });
}

it('says which limit refused, and that the user did not', async () => {
  // Arrange
  const { tool, terminals, ptys } = setup({ allow: false, limit: 'No sudo' });
  await terminals.start('floor-1', MINE);

  // Act
  const answer = await tool('terminal_run').call(CALLER, { tab: 1, command: 'id' });

  // Assert
  expect([answer, ptys.last.written]).toEqual([
    {
      text: 'The office refused this, not the user: the limit “No sudo” stops it. Do not try to get around it.',
      isError: true,
    },
    [],
  ]);
});

describe('TerminalTools, what the rule reviewer is given', () => {
  it('tells the folder web terminal_open opens in', async () => {
    // Arrange
    const { tool, live } = setup();

    // Act
    await tool('terminal_open').call(CALLER, {});

    // Assert
    expect(live).toEqual([{ tool: 'terminal_open', input: { folder: SEAT.cwd } }]);
  });

  it.each<[string, object, object]>([
    ['terminal_run', { tab: 1, command: 'y' }, { command: 'y' }],
    ['terminal_send_keys', { tab: 1, keys: 'y{enter}' }, { keys: 'y{enter}' }],
    ['terminal_close', { tab: 1 }, {}],
  ])('tells the folder of the tab and what it shows with %s', async (name, input, parts) => {
    // Arrange
    vi.useFakeTimers();
    const { tool, terminals, ptys, live } = setup();
    await terminals.start('floor-1', MINE);
    ptys.last.print('Delete the database? [y/N] ');

    // Act
    const calling = tool(name).call(CALLER, input);
    await vi.advanceTimersByTimeAsync(QUIET_MS);
    await calling;

    // Assert
    vi.useRealTimers();
    expect(live).toEqual([
      {
        tool: name,
        input: {
          folder: SEAT.cwd,
          tabTitle: 'orders-api',
          running: true,
          screen: 'Delete the database? [y/N] ',
          ...parts,
        },
        again: expect.any(Function),
      },
    ]);
  });

  it('tells only the end of a long screen', async () => {
    // Arrange
    const { tool, terminals, ptys, live } = setup();
    await terminals.start('floor-1', MINE);
    ptys.last.print(`${'a'.repeat(SCREEN_CHARS)}end`);

    // Act
    await tool('terminal_send_keys').call(CALLER, { tab: 1, keys: 'y' });

    // Assert
    expect(live[0]?.input.screen).toBe(`${SCREEN_CUT}${'a'.repeat(SCREEN_CHARS - 3)}end`);
  });

  it('tells more lines than terminal_read shows by default, when they fit', async () => {
    // Arrange
    const { tool, terminals, ptys, live } = setup();
    await terminals.start('floor-1', MINE);
    const printed = Array.from({ length: 100 }, (_, index) => `${index}`).join('\n');
    ptys.last.print(printed);

    // Act
    await tool('terminal_send_keys').call(CALLER, { tab: 1, keys: 'y' });

    // Assert
    expect(live[0]?.input.screen).toBe(printed);
  });
});
