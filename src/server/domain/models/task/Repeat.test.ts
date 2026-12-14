import { InvalidRepeatFailure } from './failures/InvalidRepeatFailure';
import {
  changedPaths,
  describeRepeat,
  MAX_MISSED_ROUNDS,
  MAX_REPEAT_SECONDS,
  noteMissedRounds,
  pauseRepeat,
  quietRepeatRun,
  type RepeatInput,
  repeatDue,
  repeatLater,
  repeatNextIn,
  resumeRepeat,
  scheduleRepeat,
  stopRepeating,
  type TaskRepeat,
  takeRepeatRun,
  waitText,
} from './Repeat';
import { abandonTask, closeTask, createTask, type Task, turnEnded } from './Task';
import { repeatAfterTurn } from './TaskRepeat';

const NOW = '2026-12-11T10:00:00.000Z';
const at = (seconds: number) => new Date(Date.parse(NOW) + seconds * 1000).toISOString();

const WORKED = { at: NOW, outcome: 'worked' } as const;

const REPEAT: TaskRepeat = { instruction: 'Check the inbox', everySeconds: 600, paused: false, runs: 2, quietRuns: 0 };

function aTask(overrides: Partial<Task> = {}): Task {
  const [task] = createTask({
    id: 'task-1',
    floorId: 'floor-1',
    staffId: 'staff-1',
    agentTypeId: 'software-engineer',
    harnessId: 'claude-code',
    prompt: 'Watch the inbox',
    runMode: 'manual',
    now: NOW,
  });
  return { ...task!, status: 'idle', ...overrides };
}

const repeating = (repeat: Partial<TaskRepeat> = {}, overrides: Partial<Task> = {}) =>
  aTask({ ...overrides, repeat: { ...REPEAT, ...repeat } });

describe('Repeat', () => {
  describe('scheduleRepeat', () => {
    it('repeats a task between turns from now, and one in a turn from the end of it', () => {
      // Act
      const [idle] = scheduleRepeat(aTask(), { instruction: '  Check the inbox ', everySeconds: 600 }, NOW);
      const [working] = scheduleRepeat(aTask({ status: 'working' }), { instruction: 'Check', everySeconds: 60 }, NOW);

      // Assert
      expect({ idle: idle?.repeat, working: working?.repeat }).toEqual({
        idle: {
          instruction: 'Check the inbox',
          everySeconds: 600,
          paused: false,
          runs: 0,
          quietRuns: 0,
          nextRunAt: at(600),
        },
        working: { instruction: 'Check', everySeconds: 60, paused: false, runs: 0, quietRuns: 0 },
      });
    });

    it('replaces an earlier repeat, keeping the count of runs, and keeps a check command', () => {
      // Act
      const [task] = scheduleRepeat(
        repeating({ paused: true, checkLast: 'old', quietRuns: 3 }),
        { instruction: 'Look at PR 42', everySeconds: 300, check: ' gh pr view 42 --json state ' },
        NOW,
      );

      // Assert
      expect(task?.repeat).toEqual({
        instruction: 'Look at PR 42',
        everySeconds: 300,
        paused: false,
        runs: 2,
        quietRuns: 0,
        check: 'gh pr view 42 --json state',
        nextRunAt: at(300),
      });
    });

    it.each([
      ['a sub-task', aTask({ parentTaskId: 'parent' }), 'Check', 60, undefined, /sub-task cannot repeat/],
      ['a closed task', aTask({ status: 'closed' }), 'Check', 60, undefined, /closed task cannot repeat/],
      ['no instruction', aTask(), '   ', 60, undefined, /what to do at each run/],
      ['a long instruction', aTask(), 'x'.repeat(2001), 60, undefined, /under 2000 characters/],
      ['too short a wait', aTask(), 'Check', 29, undefined, /29 is out of range/],
      ['too long a wait', aTask(), 'Check', MAX_REPEAT_SECONDS + 1, undefined, /out of range/],
      ['a fraction of a second', aTask(), 'Check', 60.5, undefined, /whole number/],
      ['a long check', aTask(), 'Check', 60, 'x'.repeat(2001), /check command under 2000/],
    ])('refuses %s', (_, task, instruction, everySeconds, check, why) => {
      // Act
      const [, failure] = scheduleRepeat(task, { instruction, everySeconds, ...(check ? { check } : {}) }, NOW);

      // Assert
      expect(failure).toBeInstanceOf(InvalidRepeatFailure);
      expect(failure?.message).toMatch(why);
    });
  });

  describe('repeatNextIn', () => {
    it('sets the next run from now between turns, and from the end of a running turn', () => {
      // Act
      const [idle] = repeatNextIn(repeating(), 1800, NOW);
      const [working] = repeatNextIn(repeating({}, { status: 'working' }), 1800, NOW);
      const [paused] = repeatNextIn(repeating({ paused: true }), 1800, NOW);

      // Assert
      expect({
        idle: idle?.repeat.nextRunAt,
        working: [working?.repeat.nextInSeconds, working?.repeat.nextRunAt],
        paused: paused?.repeat.nextRunAt,
      }).toEqual({ idle: at(1800), working: [1800, undefined], paused: undefined });
    });

    it('refuses a task that does not repeat, or a wait out of range', () => {
      // Act
      const [, none] = repeatNextIn(aTask(), 60, NOW);
      const [, range] = repeatNextIn(repeating(), 5, NOW);

      // Assert
      expect([none?.message, range?.message]).toEqual([
        'This task does not repeat: schedule it first.',
        expect.stringMatching(/5 is out of range/),
      ]);
    });
  });

  describe('stopRepeating', () => {
    it('ends the repeat and leaves the task as it is', () => {
      // Act
      const [stopped] = stopRepeating(repeating(), at(5));
      const [, failure] = stopRepeating(aTask(), NOW);

      // Assert
      expect({ stopped, failure: failure?.message }).toEqual({
        stopped: { ...aTask(), updatedAt: at(5) },
        failure: 'This task does not repeat.',
      });
    });
  });

  describe('pauseRepeat', () => {
    it('pauses with no next run, and resumes one interval away, or at the end of a running turn', () => {
      // Act
      const [paused] = pauseRepeat(repeating({ nextRunAt: at(10), nextInSeconds: 90 }), true, NOW);
      const [resumed] = pauseRepeat(repeating({ paused: true }), false, NOW);
      const [resumedInTurn] = pauseRepeat(repeating({ paused: true }, { status: 'working' }), false, NOW);

      // Assert
      expect([paused?.repeat, resumed?.repeat?.nextRunAt, resumedInTurn?.repeat?.nextRunAt]).toEqual([
        { ...REPEAT, paused: true },
        at(600),
        undefined,
      ]);
    });

    it('leaves a repeat already as asked, and refuses a task that does not repeat', () => {
      // Arrange
      const task = repeating({ paused: true });

      // Act
      const [same] = pauseRepeat(task, true, at(5));
      const [, failure] = pauseRepeat(aTask(), true, NOW);

      // Assert
      expect({ same, failure: failure?.message }).toEqual({ same: task, failure: 'This task does not repeat.' });
    });
  });

  describe('repeatAfterTurn', () => {
    it('runs next after the interval, or the wait chosen for this once, and not at all while paused', () => {
      // Act
      const every = repeatAfterTurn(REPEAT, NOW, 0);
      const once = repeatAfterTurn({ ...REPEAT, nextInSeconds: 45 }, NOW, 0);
      const paused = repeatAfterTurn({ ...REPEAT, paused: true, nextRunAt: at(1), nextInSeconds: 45 }, NOW, 0);

      // Assert
      expect([every, once, paused]).toEqual([
        { ...REPEAT, nextRunAt: at(600) },
        { ...REPEAT, nextRunAt: at(45) },
        { ...REPEAT, paused: true },
      ]);
    });

    it('counts the tokens of the round that ended, and only of a round that did work', () => {
      // Arrange
      const worked = { at: NOW, outcome: 'worked' as const };
      const quiet = { at: NOW, outcome: 'quiet' as const };

      // Act
      const counted = repeatAfterTurn({ ...REPEAT, rounds: [quiet, worked], roundTokensFrom: 1000 }, NOW, 1250);
      const notWorked = repeatAfterTurn({ ...REPEAT, rounds: [quiet], roundTokensFrom: 1000 }, NOW, 1250);

      // Assert
      expect([counted.rounds, counted.roundTokensFrom, notWorked.rounds]).toEqual([
        [quiet, { ...worked, tokens: 250 }],
        undefined,
        [quiet],
      ]);
    });

    it('is what ending a turn does, and closing a task ends the repeat', () => {
      // Arrange
      const task = repeating({}, { status: 'working' });

      // Act
      const [ended] = turnEnded(task, NOW);
      const [closed] = closeTask(repeating(), NOW);
      const abandoned = abandonTask(repeating({}, { status: 'working' }), NOW);

      // Assert
      expect([ended?.repeat?.nextRunAt, closed?.repeat, abandoned.repeat]).toEqual([at(600), undefined, undefined]);
    });
  });

  describe('repeatDue', () => {
    it.each([
      ['an idle task whose time came', repeating({ nextRunAt: NOW }), true],
      ['a task stopped when the office closed', repeating({ nextRunAt: NOW }, { status: 'stopped' }), true],
      ['a task before its time', repeating({ nextRunAt: at(1) }), false],
      ['a task with no next run', repeating(), false],
      ['a paused task', repeating({ nextRunAt: NOW, paused: true }), false],
      ['a task in a turn', repeating({ nextRunAt: NOW }, { status: 'working' }), false],
      ['a failed task', repeating({ nextRunAt: NOW }, { status: 'failed' }), false],
      [
        'a task that waits for a reply',
        repeating({ nextRunAt: NOW }, { needsReply: [{ text: 'Which?', options: [] }] }),
        false,
      ],
      ['a task that does not repeat', aTask(), false],
    ])('%s: %s', (_, task, due) => {
      // Act
      const result = repeatDue(task, NOW);

      // Assert
      expect(result).toBe(due);
    });
  });

  describe('takeRepeatRun', () => {
    it('counts the run and gives its message', () => {
      // Act
      const [run] = takeRepeatRun(repeating({ nextRunAt: NOW }), NOW);

      // Assert
      expect({ repeat: run?.task.repeat, message: run?.message }).toEqual({
        repeat: { ...REPEAT, runs: 3, lastRunAt: NOW, rounds: [WORKED], roundTokensFrom: 0 },
        message: '[Scheduled run 3] Check the inbox',
      });
    });

    it('runs early when the user asks, between turns only', () => {
      // Act
      const [early] = takeRepeatRun(repeating({ nextRunAt: at(100) }), NOW, { early: true });
      const [, notDue] = takeRepeatRun(repeating({ nextRunAt: at(100) }), NOW);
      const [, working] = takeRepeatRun(repeating({}, { status: 'working' }), NOW, { early: true });
      const [, none] = takeRepeatRun(aTask(), NOW, { early: true });

      // Assert
      expect([early?.message, notDue?.message, working?.message, none?.message]).toEqual([
        '[Scheduled run 3] Check the inbox',
        'No run is due.',
        'A run starts only between turns; this task is working.',
        'This task does not repeat.',
      ]);
    });

    it('carries what the check printed, and how many quiet checks came before', () => {
      // Arrange
      const check = { check: 'gh pr view 42', nextRunAt: NOW };

      // Act
      const [first] = takeRepeatRun(repeating(check), NOW, { checkResult: 'open, 1 vote' });
      const [afterOne] = takeRepeatRun(repeating({ ...check, quietRuns: 1 }), NOW, { checkResult: 'x' });
      const [afterTwo] = takeRepeatRun(repeating({ ...check, quietRuns: 2 }), NOW, { checkResult: 'x' });
      const [noCheck] = takeRepeatRun(repeating({ nextRunAt: NOW }), NOW, { checkResult: 'x' });

      // Assert
      expect({
        first: first?.message,
        firstRepeat: first?.task.repeat,
        afterOne: afterOne?.message,
        afterTwo: afterTwo?.message,
        noCheck: noCheck?.message,
      }).toEqual({
        first:
          '[Scheduled run 3] Check the inbox\n\nThe check `gh pr view 42` printed this, which changed since the last run:\nopen, 1 vote',
        firstRepeat: {
          ...REPEAT,
          runs: 3,
          lastRunAt: NOW,
          check: 'gh pr view 42',
          checkLast: 'open, 1 vote',
          rounds: [WORKED],
          roundTokensFrom: 0,
        },
        afterOne: expect.stringContaining('since the last run (1 quiet check before this one found nothing new):\nx'),
        afterTwo: expect.stringContaining('(2 quiet checks before this one found nothing new)'),
        noCheck: '[Scheduled run 3] Check the inbox',
      });
    });
  });

  describe('quietRepeatRun', () => {
    it('skips a run whose check printed the same, waiting twice as long each time, up to eight intervals and a day', () => {
      // Arrange
      const check = { check: 'gh pr view 42', checkLast: 'open' };

      // Act
      const first = quietRepeatRun(repeating(check), 'open', NOW);
      const capped = quietRepeatRun(repeating({ ...check, quietRuns: 5 }), 'open', NOW);
      const day = quietRepeatRun(repeating({ ...check, everySeconds: 50_000 }), 'open', NOW);

      // Assert
      expect([first?.repeat, capped?.repeat.nextRunAt, day?.repeat.nextRunAt]).toEqual([
        { ...REPEAT, ...check, quietRuns: 1, nextRunAt: at(1200), rounds: [{ at: NOW, outcome: 'quiet' }] },
        at(4800),
        at(MAX_REPEAT_SECONDS),
      ]);
    });

    it.each([
      ['something changed', repeating({ check: 'c', checkLast: 'open' }), 'merged'],
      ['nothing to compare with yet', repeating({ check: 'c' }), 'open'],
      ['no check', repeating({ checkLast: 'open' }), 'open'],
      ['no repeat', aTask(), 'open'],
    ])('runs when %s', (_, task, result) => {
      // Act
      const quiet = quietRepeatRun(task, result, NOW);

      // Assert
      expect(quiet).toBeUndefined();
    });
  });

  describe('repeatLater', () => {
    it('puts the next run one interval away, unless paused, in a turn or not repeating', () => {
      // Arrange
      const tasks = [repeating(), repeating({ paused: true }), repeating({}, { status: 'working' }), aTask()];

      // Act
      const next = tasks.map((task) => repeatLater(task, NOW).repeat?.nextRunAt);

      // Assert
      expect(next).toEqual([at(600), undefined, undefined, undefined]);
    });
  });

  describe('resumeRepeat', () => {
    it('runs a repeat whose run was cut off soon, and leaves the others as they are', () => {
      // Arrange
      const tasks = [
        repeating({}, { status: 'stopped' }),
        repeating({ nextRunAt: at(300) }, { status: 'stopped' }),
        repeating({ paused: true }),
        repeating({}, { status: 'working' }),
        repeating({}, { status: 'closed' }),
        aTask(),
      ];

      // Act
      const next = tasks.map((task) => resumeRepeat(task, NOW).repeat?.nextRunAt);

      // Assert
      expect(next).toEqual([at(10), at(300), undefined, undefined, undefined, undefined]);
    });
  });

  describe('describeRepeat', () => {
    it('tells the agent how the repeat stands', () => {
      // Act
      const lines = [
        describeRepeat(repeating({ nextRunAt: at(95), check: 'gh pr view 42', runs: 1 }), NOW),
        describeRepeat(repeating({ paused: true }), NOW),
        describeRepeat(repeating({}, { status: 'working' }), NOW),
        describeRepeat(repeating({ nextInSeconds: 3600 }, { status: 'working' }), NOW),
        describeRepeat(repeating({ nextRunAt: at(-5) }), NOW),
        describeRepeat(aTask(), NOW),
        describeRepeat(repeating({ nextRunAt: at(60), trigger: { kind: 'app', appId: 'a', command: 'b' } }), NOW),
      ];

      // Assert
      expect(lines).toEqual([
        'This task repeats every 10 minutes: "Check the inbox". Before each run the office runs the check `gh pr view 42`. The next run is in 1 minute. 1 run has started so far.',
        'This task repeats every 10 minutes: "Check the inbox". The user paused it: no run starts until they resume it. 2 runs have started so far.',
        'This task repeats every 10 minutes: "Check the inbox". The next run is 10 minutes after this turn ends. 2 runs have started so far.',
        'This task repeats every 10 minutes: "Check the inbox". The next run is 1 hour after this turn ends. 2 runs have started so far.',
        'This task repeats every 10 minutes: "Check the inbox". The next run is in 0 seconds. 2 runs have started so far.',
        'This task does not repeat.',
        'This task repeats every 10 minutes: "Check the inbox". Before each run the office runs an app’s command; a run starts only when what it prints changed. The next run is in 1 minute. 2 runs have started so far.',
      ]);
    });

    it.each([
      [1, '1 second'],
      [45, '45 seconds'],
      [60, '1 minute'],
      [5400, '1 hour 30 minutes'],
      [7260, '2 hours 1 minute'],
      [86_400, '1 day'],
      [2 * 86_400 + 60, '2 days 1 minute'],
    ])('says %i seconds as "%s"', (seconds, text) => {
      // Act
      const said = waitText(seconds);

      // Assert
      expect(said).toBe(text);
    });
  });

  describe('automations', () => {
    const schedule = (input: Partial<RepeatInput>) =>
      scheduleRepeat(aTask(), { instruction: 'Look', everySeconds: 60, ...input }, NOW);

    it('keeps a file trigger’s paths trimmed and once each, a failing-check trigger, and drops the plain schedule', () => {
      // Act
      const [files] = schedule({ trigger: { kind: 'files', paths: [' src ', 'src', '', 'docs/a.md'] } });
      const [check] = schedule({ trigger: { kind: 'failingCheck', ruleId: ' rule-1 ' } });
      const [plain] = schedule({ trigger: { kind: 'schedule' } });
      const [app] = schedule({ trigger: { kind: 'app', appId: ' app-1 ', command: ' refresh ' } });

      // Assert
      expect([files?.repeat.trigger, check?.repeat.trigger, plain?.repeat.trigger, app?.repeat.trigger]).toEqual([
        { kind: 'files', paths: ['src', 'docs/a.md'] },
        { kind: 'failingCheck', ruleId: 'rule-1' },
        undefined,
        { kind: 'app', appId: 'app-1', command: 'refresh' },
      ]);
    });

    it.each([
      [{ kind: 'app', appId: 'app-1', command: ' ' }, 'Choose the app command whose output starts a round.'],
      [{ kind: 'app', appId: ' ', command: 'refresh' }, 'Choose the app command whose output starts a round.'],
      [{ kind: 'files', paths: [' '] }, "Watch 1 to 10 paths in the floor's folder."],
      [
        { kind: 'files', paths: Array.from({ length: 11 }, (_, index) => `p${index}`) },
        "Watch 1 to 10 paths in the floor's folder.",
      ],
      [{ kind: 'files', paths: ['/etc'] }, "Give each path inside the floor's folder, as it is written from there."],
      [
        { kind: 'files', paths: ['C:\\code'] },
        "Give each path inside the floor's folder, as it is written from there.",
      ],
      [
        { kind: 'files', paths: ['src/../..'] },
        "Give each path inside the floor's folder, as it is written from there.",
      ],
      [{ kind: 'failingCheck', ruleId: ' ' }, 'Choose the check whose failure starts a round.'],
    ] as const)('refuses the trigger %o', (trigger, message) => {
      // Act
      const [, failure] = schedule({ trigger });

      // Assert
      expect(failure?.message).toBe(message);
    });

    it('keeps office hours with their days once each and in order, and refuses hours that never open', () => {
      // Act
      const [kept] = schedule({ hours: { days: [5, 1, 1, 9, 1.5], from: 540, to: 1020 } });
      const failures = [
        schedule({ hours: { days: [], from: 540, to: 1020 } })[1],
        schedule({ hours: { days: [1], from: 600, to: 600 } })[1],
        schedule({ hours: { days: [1], from: -1, to: 600 } })[1],
        schedule({ hours: { days: [1], from: 0, to: 1500 } })[1],
      ];

      // Assert
      expect({ hours: kept?.repeat.hours, failures: failures.map((failure) => failure?.message) }).toEqual({
        hours: { days: [1, 5], from: 540, to: 1020 },
        failures: failures.map(() => 'Office hours need at least one day and a start before their end.'),
      });
    });

    it('lists every changed file when there was nothing to compare with', () => {
      // Act
      const [run] = takeRepeatRun(repeating({ nextRunAt: NOW, trigger: { kind: 'files', paths: ['src'] } }), NOW, {
        checkResult: 'src/a.ts\t1:1',
      });

      // Assert
      expect(run?.message).toBe(
        '[Scheduled run 3] Check the inbox\n\nThese files changed since the last look:\n- src/a.ts',
      );
    });

    it('notes missed rounds only once one was missed, at most ten', () => {
      // Act
      const notes = [
        noteMissedRounds(repeating(), NOW).repeat?.rounds,
        noteMissedRounds(repeating({ nextRunAt: at(-599) }), NOW).repeat?.rounds,
        noteMissedRounds(repeating({ nextRunAt: at(-600 * 50) }), NOW).repeat?.rounds?.length,
      ];

      // Assert
      expect(notes).toEqual([undefined, undefined, MAX_MISSED_ROUNDS]);
    });

    it('lists the paths that changed between two looks, at most twenty', () => {
      // Act
      const many = Array.from({ length: 25 }, (_, index) => `f${String(index).padStart(2, '0')}\t1`).join('\n');
      const paths = [changedPaths('a\t1\nb\t1', 'a\t2\nc\t1'), changedPaths('', many).length];

      // Assert
      expect(paths).toEqual([['a', 'b', 'c'], 20]);
    });

    it('tells the agent what starts its rounds and the hours they keep', () => {
      // Act
      const lines = [
        describeRepeat(repeating({ nextRunAt: at(60), trigger: { kind: 'files', paths: ['src', 'docs'] } }), NOW),
        describeRepeat(
          repeating({
            nextRunAt: at(60),
            trigger: { kind: 'failingCheck', ruleId: 'r' },
            hours: { days: [1, 5], from: 540, to: 1020 },
          }),
          NOW,
        ),
      ];

      // Assert
      expect(lines).toEqual([
        'This task repeats every 10 minutes: "Check the inbox". A run starts only when files under src, docs changed. The next run is in 1 minute. 2 runs have started so far.',
        'This task repeats every 10 minutes: "Check the inbox". A run starts only when one of the floor’s checks fails. Runs keep office hours: Monday, Friday, 09:00 to 17:00. The next run is in 1 minute. 2 runs have started so far.',
      ]);
    });
  });
});
