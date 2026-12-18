import { aFloor } from '../../../../test/builders';
import { FakePseudoTerminals } from '../../../../test/FakePseudoTerminals';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { StorageFailure } from '../../models/StorageFailure';
import { TerminalFailure } from '../../models/TerminalFailure';
import { TerminalNotFoundFailure } from '../../models/TerminalNotFoundFailure';
import {
  DEFAULT_WAIT_MS,
  FloorTerminals,
  MAX_WAIT_MS,
  OUTPUT_BATCH_MS,
  QUIET_MS,
} from './FloorTerminals';

const models = new TestModels();

const YOU = { kind: 'you' } as const;

function setup() {
  const floors = new InMemoryRepository<Floor>([
    aFloor(),
    aFloor({ id: 'floor-2', path: '/work/other' }),
  ]);
  const ptys = new FakePseudoTerminals();
  const events = new RecordingEvents();
  const terminals = new FloorTerminals(
    floors,
    ptys,
    events,
    new SequentialIds(),
    new FixedClock(),
    models.terminal,
  );
  return { floors, ptys, events, terminals };
}

describe('FloorTerminals', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('start', () => {
    it('starts a shell in the floor folder and lists the tab', async () => {
      // Arrange
      const { terminals, ptys, events } = setup();

      // Act
      const [tab] = await terminals.start('floor-1', YOU, { cols: 80, rows: 24 });

      // Assert
      expect({
        tab,
        options: ptys.last.options,
        listed: terminals.list('floor-1'),
        changed: events.ofType('office.changed').length,
      }).toEqual({
        tab: {
          id: 'tab-1',
          floorId: 'floor-1',
          number: 1,
          title: 'orders-api',
          openedBy: YOU,
          status: 'running',
          createdAt: TEST_NOW,
        },
        options: { cwd: '/work/orders-api', cols: 80, rows: 24 },
        listed: [tab],
        changed: 1,
      });
    });

    it('starts at a usual size when none is given', async () => {
      // Arrange
      const { terminals, ptys } = setup();

      // Act
      await terminals.start('floor-1', YOU);

      // Assert
      expect(ptys.last.options).toEqual({ cwd: '/work/orders-api', cols: 100, rows: 30 });
    });

    it('starts a shell in the folder it is given', async () => {
      // Arrange
      const { terminals, ptys } = setup();

      // Act
      await terminals.start('floor-1', YOU, { cwd: '/work/orders-api.worktrees/fix' });

      // Assert
      expect(ptys.last.options).toEqual({
        cwd: '/work/orders-api.worktrees/fix',
        cols: 100,
        rows: 30,
      });
    });

    it('numbers each floor’s tabs after the highest one open', async () => {
      // Arrange
      const { terminals } = setup();
      await terminals.start('floor-1', YOU);
      await terminals.start('floor-1', YOU);
      await terminals.start('floor-2', YOU);
      terminals.close('tab-1');

      // Act
      await terminals.start('floor-1', YOU);

      // Assert
      expect({
        numbers: terminals.list().map((tab) => [tab.id, tab.number]),
        found: terminals.numbered('floor-1', 3)?.id,
        missing: terminals.numbered('floor-2', 2),
      }).toEqual({
        numbers: [
          ['tab-2', 2],
          ['tab-3', 1],
          ['tab-4', 3],
        ],
        found: 'tab-4',
        missing: undefined,
      });
    });

    it('lists every floor tab when no floor is named', async () => {
      // Arrange
      const { terminals } = setup();
      await terminals.start('floor-1', YOU);

      // Act
      await terminals.start('floor-2', YOU);

      // Assert
      expect([terminals.list().length, terminals.list('floor-2').map((tab) => tab.id)]).toEqual([
        2,
        ['tab-2'],
      ]);
    });

    it('refuses a floor it does not know', async () => {
      // Arrange
      const { terminals } = setup();

      // Act
      const [, failure] = await terminals.start('nowhere', YOU);

      // Assert
      expect(failure).toEqual(new FloorNotFoundFailure('nowhere'));
    });

    it('passes on a storage failure', async () => {
      // Arrange
      const { terminals, floors } = setup();
      floors.failOn('get', new StorageFailure('disk'));

      // Act
      const [, failure] = await terminals.start('floor-1', YOU);

      // Assert
      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it('passes on a shell that cannot start', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      ptys.failing = 'no pty';

      // Act
      const [, failure] = await terminals.start('floor-1', YOU);

      // Assert
      expect([failure, terminals.list()]).toEqual([new TerminalFailure('no pty'), []]);
    });
  });

  describe('output', () => {
    it('sends output out in numbered batches and keeps it', async () => {
      // Arrange
      const { terminals, ptys, events } = setup();
      await terminals.start('floor-1', YOU);
      ptys.last.print('hel');
      ptys.last.print('lo');

      // Act
      vi.advanceTimersByTime(OUTPUT_BATCH_MS);
      ptys.last.print('!');
      const [history] = terminals.history('tab-1');

      // Assert
      expect({ sent: events.ofType('terminal.output'), history }).toEqual({
        sent: [
          { type: 'terminal.output', tabId: 'tab-1', seq: 1, data: 'hello' },
          { type: 'terminal.output', tabId: 'tab-1', seq: 2, data: '!' },
        ],
        history: { text: 'hello!', seq: 2 },
      });
    });

    it('names the tab after the title a program gives its window', async () => {
      // Arrange
      const { terminals, ptys, events } = setup();
      await terminals.start('floor-1', YOU);
      ptys.last.print('\u001b]0;vim notes.md\u0007');
      vi.advanceTimersByTime(OUTPUT_BATCH_MS);
      const changed = events.ofType('office.changed').length;

      // Act
      ptys.last.print('\u001b]0;vim notes.md\u0007');
      vi.advanceTimersByTime(OUTPUT_BATCH_MS);

      // Assert
      expect([terminals.list()[0]?.title, changed, events.ofType('office.changed').length]).toEqual(
        ['vim notes.md', 2, 2],
      );
    });

    it('marks the tab exited when its shell ends', async () => {
      // Arrange
      const { terminals, ptys, events } = setup();
      await terminals.start('floor-1', YOU);
      ptys.last.print('bye');

      // Act
      ptys.last.exit(3);

      // Assert
      expect({
        tab: terminals.list()[0],
        sent: events.ofType('terminal.output').map((event) => event.data),
        changed: events.ofType('office.changed').length,
      }).toEqual({
        tab: expect.objectContaining({ status: 'exited', exitCode: 3 }),
        sent: ['bye'],
        changed: 2,
      });
    });

    it('ignores a shell that ends after its tab closed', async () => {
      // Arrange
      const { terminals, ptys, events } = setup();
      await terminals.start('floor-1', YOU);
      terminals.close('tab-1');

      // Act
      ptys.last.exit(0);

      // Assert
      expect(events.ofType('office.changed').length).toBe(2);
    });
  });

  describe('input and size', () => {
    it('types into the shell and resizes it', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      await terminals.start('floor-1', YOU);

      // Act
      const results = [terminals.input('tab-1', 'ls\r'), terminals.resize('tab-1', 120, 40)];

      // Assert
      expect([results, ptys.last.written, ptys.last.sizes]).toEqual([
        [
          [undefined, undefined],
          [undefined, undefined],
        ],
        ['ls\r'],
        [[120, 40]],
      ]);
    });

    it('leaves an exited shell alone', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      await terminals.start('floor-1', YOU);
      ptys.last.exit(0);

      // Act
      terminals.input('tab-1', 'ls\r');
      terminals.resize('tab-1', 120, 40);
      terminals.close('tab-1');

      // Assert
      expect([ptys.last.written, ptys.last.sizes, ptys.last.killed]).toEqual([[], [], false]);
    });

    it.each([
      ['input', (terminals: FloorTerminals) => terminals.input('nope', 'x')],
      ['resize', (terminals: FloorTerminals) => terminals.resize('nope', 1, 1)],
      ['history', (terminals: FloorTerminals) => terminals.history('nope')],
      ['close', (terminals: FloorTerminals) => terminals.close('nope')],
      ['read', (terminals: FloorTerminals) => terminals.read('nope')],
      ['sendKeys', (terminals: FloorTerminals) => terminals.sendKeys('nope', '{enter}')],
    ])('refuses %s for a tab it does not know', (_name, act) => {
      // Arrange
      const { terminals } = setup();

      // Act
      const [, failure] = act(terminals);

      // Assert
      expect(failure).toEqual(new TerminalNotFoundFailure('nope'));
    });
  });

  describe('closing', () => {
    it('ends the shell and forgets the tab', async () => {
      // Arrange
      const { terminals, ptys, events } = setup();
      await terminals.start('floor-1', YOU);
      ptys.last.print('pending');

      // Act
      terminals.close('tab-1');
      vi.advanceTimersByTime(OUTPUT_BATCH_MS);

      // Assert
      expect([ptys.last.killed, terminals.list(), events.ofType('terminal.output')]).toEqual([
        true,
        [],
        [],
      ]);
    });

    it('closes only the floor tabs when a floor closes', async () => {
      // Arrange
      const { terminals, events } = setup();
      await terminals.start('floor-1', YOU);
      await terminals.start('floor-2', YOU);
      await terminals.start('floor-1', YOU);

      // Act
      terminals.closeFloor('floor-1');
      terminals.closeFloor('floor-1');

      // Assert
      expect([
        terminals.list().map((tab) => tab.id),
        events.ofType('office.changed').length,
      ]).toEqual([['tab-2'], 4]);
    });

    it('ends every shell on shutdown', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      await terminals.start('floor-1', YOU);
      await terminals.start('floor-2', YOU);

      // Act
      terminals.shutdown();

      // Assert
      expect([ptys.spawned.map((pty) => pty.killed), terminals.list()]).toEqual([[true, true], []]);
    });
  });

  describe('agent use', () => {
    const AGENT = { kind: 'agent', taskId: 'task-1', name: 'Ada' } as const;

    it('reads the last lines of the output as plain text', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      await terminals.start('floor-1', AGENT);
      ptys.last.print('one\r\n\u001b[31mred\u001b[0m\r\nline three\r\n\r\n');

      // Act
      const reads = [terminals.read('tab-1', 2), terminals.read('tab-1')];

      // Assert
      expect(reads).toEqual([
        [{ output: 'red\nline three', running: true }, undefined],
        [{ output: 'one\nred\nline three', running: true }, undefined],
      ]);
    });

    it('types keys into the shell', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      await terminals.start('floor-1', AGENT);

      // Act
      terminals.sendKeys('tab-1', 'q{ctrl-c}');

      // Assert
      expect(ptys.last.written).toEqual(['q\u0003']);
    });

    it('runs a command and gives back what it printed once the shell is quiet', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      await terminals.start('floor-1', AGENT);
      ptys.last.print('old output');
      const running = terminals.run('tab-1', 'npm test');
      ptys.last.print('npm test\r\n');
      await vi.advanceTimersByTimeAsync(QUIET_MS - 1);
      ptys.last.print('\u001b[32mpassed\u001b[0m\r\n');

      // Act
      await vi.advanceTimersByTimeAsync(QUIET_MS);

      // Assert
      expect([await running, ptys.last.written]).toEqual([
        [{ output: 'npm test\npassed\n', running: true }, undefined],
        ['npm test\r'],
      ]);
    });

    it('gives back what there is when the wait is up', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      await terminals.start('floor-1', AGENT);
      const running = terminals.run('tab-1', 'watch', QUIET_MS * 2);
      const ticker = setInterval(() => ptys.last.print('.'), QUIET_MS / 2);

      // Act
      await vi.advanceTimersByTimeAsync(QUIET_MS * 2);
      clearInterval(ticker);

      // Assert
      expect(await running).toEqual([{ output: '...', running: true }, undefined]);
    });

    it('stops waiting when the shell ends', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      await terminals.start('floor-1', AGENT);
      const running = terminals.run('tab-1', 'exit 2');

      // Act
      ptys.last.print('logout\r\n');
      ptys.last.exit(2);

      // Assert
      expect(await running).toEqual([{ output: 'logout\n', running: false }, undefined]);
    });

    it.each([
      [1, QUIET_MS],
      [DEFAULT_WAIT_MS * 100, MAX_WAIT_MS],
    ])('keeps a wait of %i within bounds', async (wait, bound) => {
      // Arrange
      const { terminals, ptys } = setup();
      await terminals.start('floor-1', AGENT);
      const ticker = setInterval(() => ptys.last.print('.'), QUIET_MS / 2);
      let done = false;
      void terminals.run('tab-1', 'watch', wait).then(() => {
        done = true;
      });

      // Act
      await vi.advanceTimersByTimeAsync(bound - 1);
      const early = done;
      await vi.advanceTimersByTimeAsync(1);
      clearInterval(ticker);

      // Assert
      expect([early, done]).toEqual([false, true]);
    });

    it('refuses to run in a tab it does not know', async () => {
      // Arrange
      const { terminals } = setup();

      // Act
      const [, failure] = await terminals.run('nope', 'ls');

      // Assert
      expect(failure).toEqual(new TerminalNotFoundFailure('nope'));
    });
  });
  describe('commands', () => {
    const NPM = { file: 'npm', args: ['test'], env: { CI: '1' } };

    it('runs a program in a tab named after it, and tells what it printed and how it ended', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      const [tab] = await terminals.start('floor-1', YOU, {
        command: NPM,
        cwd: '/work/orders-api.worktrees/ada',
      });

      // Act
      ptys.last.print('\u001b[32mok\u001b[0m 3 tests\r\n');
      const running = terminals.output(tab!.id)[0];
      ptys.last.exit(1);
      const ended = terminals.output(tab!.id)[0];

      // Assert
      expect({ title: tab!.title, options: ptys.last.options, running, ended }).toEqual({
        title: 'npm test',
        options: { cwd: '/work/orders-api.worktrees/ada', cols: 100, rows: 30, command: NPM },
        running: { output: 'ok 3 tests\n', running: true },
        ended: { output: 'ok 3 tests\n', running: false, exitCode: 1 },
      });
    });

    it('waits for a program to end, or answers at once when it has', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      const [tab] = await terminals.start('floor-1', YOU, { command: NPM });

      // Act
      const waiting = terminals.exited(tab!.id);
      ptys.last.exit(0);
      const first = await waiting;
      const again = await terminals.exited(tab!.id);

      // Assert
      expect([first, again]).toEqual([
        [{ exitCode: 0 }, undefined],
        [{ exitCode: 0 }, undefined],
      ]);
    });

    it('stops waiting when the tab closes, with no exit code, whatever it printed meanwhile', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      const [tab] = await terminals.start('floor-1', YOU, { command: NPM });

      // Act
      const waiting = terminals.exited(tab!.id);
      ptys.last.print('still going');
      terminals.close(tab!.id);

      // Assert
      expect(await waiting).toEqual([{}, undefined]);
    });

    it('stops a running program and keeps the tab, and does nothing to one that ended', async () => {
      // Arrange
      const { terminals, ptys } = setup();
      const [running] = await terminals.start('floor-1', YOU, { command: NPM });
      const [ended] = await terminals.start('floor-1', YOU, { command: NPM });
      ptys.last.exit(0);

      // Act
      terminals.kill(running!.id);
      terminals.kill(ended!.id);

      // Assert
      expect({
        killed: ptys.spawned.map((pty) => pty.killed),
        tabs: terminals.list('floor-1').length,
      }).toEqual({ killed: [true, false], tabs: 2 });
    });

    it('says so for a tab that is not there', async () => {
      // Arrange
      const { terminals } = setup();

      // Act
      const failures = [
        terminals.output('nope')[1],
        (await terminals.exited('nope'))[1],
        terminals.kill('nope')[1],
      ];

      // Assert
      expect(failures).toEqual([
        new TerminalNotFoundFailure('nope'),
        new TerminalNotFoundFailure('nope'),
        new TerminalNotFoundFailure('nope'),
      ]);
    });
  });
});
