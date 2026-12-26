import { TestModels } from '../../../test/TestModels';
import { InvalidRepeatFailure } from './InvalidRepeatFailure';
import { MAX_MISSED_ROUNDS, MAX_REPEAT_SECONDS, type RepeatInput, type TaskRepeat } from './Repeat';
import type { Task } from './Task';

const models = new TestModels();

const NOW = '2026-12-11T10:00:00.000Z';
const at = (seconds: number) => new Date(Date.parse(NOW) + seconds * 1000).toISOString();

const WORKED = { at: NOW, outcome: 'worked' } as const;

const REPEAT: TaskRepeat = {
  instruction: 'Check the inbox',
  everySeconds: 600,
  paused: false,
  runs: 2,
  quietRuns: 0,
};

function aTask(overrides: Partial<Task> = {}): Task {
  const [task] = models.taskLifecycle.createTask({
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
  describe('the mark of an event round', () => {
    it('stays on a task that schedules, retimes or stops its repeat in the round', () => {
      // Arrange
      const round = repeating({}, { eventRound: true, status: 'working' });

      // Act
      const [scheduled] = models.repeat.scheduleRepeat(
        round,
        { instruction: 'Check', everySeconds: 60 },
        NOW,
      );
      const [next] = models.repeat.repeatNextIn(round, 120, NOW);
      const [stopped] = models.repeat.stopRepeating(round, NOW);

      // Assert
      expect([scheduled?.eventRound, next?.eventRound, stopped?.eventRound]).toEqual([
        true,
        true,
        true,
      ]);
    });
  });

  describe('scheduleRepeat', () => {
    it('repeats a task between turns from now, and one in a turn from the end of it', () => {
      // Act
      const [idle] = models.repeat.scheduleRepeat(
        aTask(),
        { instruction: '  Check the inbox ', everySeconds: 600 },
        NOW,
      );
      const [working] = models.repeat.scheduleRepeat(
        aTask({ status: 'working' }),
        { instruction: 'Check', everySeconds: 60 },
        NOW,
      );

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
      const [task] = models.repeat.scheduleRepeat(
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
      [
        'a sub-task',
        aTask({ parentTaskId: 'parent' }),
        'Check',
        60,
        undefined,
        /sub-task cannot repeat/,
      ],
      [
        'a closed task',
        aTask({ status: 'closed' }),
        'Check',
        60,
        undefined,
        /closed task cannot repeat/,
      ],
      ['no instruction', aTask(), '   ', 60, undefined, /what to do at each run/],
      ['a long instruction', aTask(), 'x'.repeat(2001), 60, undefined, /under 2000 characters/],
      ['too short a wait', aTask(), 'Check', 29, undefined, /29 is out of range/],
      ['too long a wait', aTask(), 'Check', MAX_REPEAT_SECONDS + 1, undefined, /out of range/],
      ['a fraction of a second', aTask(), 'Check', 60.5, undefined, /whole number/],
      ['a long check', aTask(), 'Check', 60, 'x'.repeat(2001), /check command under 2000/],
    ])('refuses %s', (_, task, instruction, everySeconds, check, why) => {
      // Act
      const [, failure] = models.repeat.scheduleRepeat(
        task,
        { instruction, everySeconds, ...(check ? { check } : {}) },
        NOW,
      );

      // Assert
      expect(failure).toBeInstanceOf(InvalidRepeatFailure);
      expect(failure?.message).toMatch(why);
    });
  });

  describe('repeatNextIn', () => {
    it('sets the next run from now between turns, and from the end of a running turn', () => {
      // Act
      const [idle] = models.repeat.repeatNextIn(repeating(), 1800, NOW);
      const [working] = models.repeat.repeatNextIn(repeating({}, { status: 'working' }), 1800, NOW);
      const [paused] = models.repeat.repeatNextIn(repeating({ paused: true }), 1800, NOW);

      // Assert
      expect({
        idle: idle?.repeat.nextRunAt,
        working: [working?.repeat.nextInSeconds, working?.repeat.nextRunAt],
        paused: paused?.repeat.nextRunAt,
      }).toEqual({ idle: at(1800), working: [1800, undefined], paused: undefined });
    });

    it('refuses a task that does not repeat, or a wait out of range', () => {
      // Act
      const [, none] = models.repeat.repeatNextIn(aTask(), 60, NOW);
      const [, range] = models.repeat.repeatNextIn(repeating(), 5, NOW);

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
      const [stopped] = models.repeat.stopRepeating(repeating(), at(5));
      const [, failure] = models.repeat.stopRepeating(aTask(), NOW);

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
      const [paused] = models.repeat.pauseRepeat(
        repeating({ nextRunAt: at(10), nextInSeconds: 90 }),
        true,
        NOW,
      );
      const [resumed] = models.repeat.pauseRepeat(repeating({ paused: true }), false, NOW);
      const [resumedInTurn] = models.repeat.pauseRepeat(
        repeating({ paused: true }, { status: 'working' }),
        false,
        NOW,
      );

      // Assert
      expect([
        paused?.repeat,
        resumed?.repeat?.nextRunAt,
        resumedInTurn?.repeat?.nextRunAt,
      ]).toEqual([{ ...REPEAT, paused: true }, at(600), undefined]);
    });

    it('leaves a repeat already as asked, and refuses a task that does not repeat', () => {
      // Arrange
      const task = repeating({ paused: true });

      // Act
      const [same] = models.repeat.pauseRepeat(task, true, at(5));
      const [, failure] = models.repeat.pauseRepeat(aTask(), true, NOW);

      // Assert
      expect({ same, failure: failure?.message }).toEqual({
        same: task,
        failure: 'This task does not repeat.',
      });
    });
  });

  describe('repeatAfterTurn', () => {
    it('runs next after the interval, or the wait chosen for this once, and not at all while paused', () => {
      // Act
      const every = models.taskRepeatRounds.repeatAfterTurn(REPEAT, NOW, 0);
      const once = models.taskRepeatRounds.repeatAfterTurn(
        { ...REPEAT, nextInSeconds: 45 },
        NOW,
        0,
      );
      const paused = models.taskRepeatRounds.repeatAfterTurn(
        { ...REPEAT, paused: true, nextRunAt: at(1), nextInSeconds: 45 },
        NOW,
        0,
      );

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
      const counted = models.taskRepeatRounds.repeatAfterTurn(
        { ...REPEAT, rounds: [quiet, worked], roundTokensFrom: 1000 },
        NOW,
        1250,
      );
      const notWorked = models.taskRepeatRounds.repeatAfterTurn(
        { ...REPEAT, rounds: [quiet], roundTokensFrom: 1000 },
        NOW,
        1250,
      );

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
      const [ended] = models.taskLifecycle.turnEnded(task, NOW);
      const [closed] = models.taskLifecycle.closeTask(repeating(), NOW);
      const abandoned = models.taskLifecycle.abandonTask(repeating({}, { status: 'working' }), NOW);

      // Assert
      expect([ended?.repeat?.nextRunAt, closed?.repeat, abandoned.repeat]).toEqual([
        at(600),
        undefined,
        undefined,
      ]);
    });
  });

  describe('repeatDue', () => {
    it.each([
      ['an idle task whose time came', repeating({ nextRunAt: NOW }), true],
      [
        'a task stopped when the office closed',
        repeating({ nextRunAt: NOW }, { status: 'stopped' }),
        true,
      ],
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
      const result = models.repeat.repeatDue(task, NOW);

      // Assert
      expect(result).toBe(due);
    });
  });

  describe('takeRepeatRun', () => {
    it('counts the run and gives its message', () => {
      // Act
      const [run] = models.repeat.takeRepeatRun(repeating({ nextRunAt: NOW }), NOW);

      // Assert
      expect({ repeat: run?.task.repeat, message: run?.message }).toEqual({
        repeat: { ...REPEAT, runs: 3, lastRunAt: NOW, rounds: [WORKED], roundTokensFrom: 0 },
        message: '[Scheduled run 3] Check the inbox',
      });
    });

    it('runs early when the user asks, between turns only', () => {
      // Act
      const [early] = models.repeat.takeRepeatRun(repeating({ nextRunAt: at(100) }), NOW, {
        early: true,
      });
      const [, notDue] = models.repeat.takeRepeatRun(repeating({ nextRunAt: at(100) }), NOW);
      const [, working] = models.repeat.takeRepeatRun(repeating({}, { status: 'working' }), NOW, {
        early: true,
      });
      const [, none] = models.repeat.takeRepeatRun(aTask(), NOW, { early: true });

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
      const [first] = models.repeat.takeRepeatRun(repeating(check), NOW, {
        checkResult: 'open, 1 vote',
      });
      const [afterOne] = models.repeat.takeRepeatRun(repeating({ ...check, quietRuns: 1 }), NOW, {
        checkResult: 'x',
      });
      const [afterTwo] = models.repeat.takeRepeatRun(repeating({ ...check, quietRuns: 2 }), NOW, {
        checkResult: 'x',
      });
      const [noCheck] = models.repeat.takeRepeatRun(repeating({ nextRunAt: NOW }), NOW, {
        checkResult: 'x',
      });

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
        afterOne: expect.stringContaining(
          'since the last run (1 quiet check before this one found nothing new):\nx',
        ),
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
      const first = models.repeat.quietRepeatRun(repeating(check), 'open', NOW);
      const capped = models.repeat.quietRepeatRun(
        repeating({ ...check, quietRuns: 5 }),
        'open',
        NOW,
      );
      const day = models.repeat.quietRepeatRun(
        repeating({ ...check, everySeconds: 50_000 }),
        'open',
        NOW,
      );

      // Assert
      expect([first?.repeat, capped?.repeat.nextRunAt, day?.repeat.nextRunAt]).toEqual([
        {
          ...REPEAT,
          ...check,
          quietRuns: 1,
          nextRunAt: at(1200),
          rounds: [{ at: NOW, outcome: 'quiet' }],
        },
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
      const quiet = models.repeat.quietRepeatRun(task, result, NOW);

      // Assert
      expect(quiet).toBeUndefined();
    });
  });

  describe('repeatLater', () => {
    it('puts the next run one interval away, unless paused, in a turn or not repeating', () => {
      // Arrange
      const tasks = [
        repeating(),
        repeating({ paused: true }),
        repeating({}, { status: 'working' }),
        aTask(),
      ];

      // Act
      const next = tasks.map((task) => models.repeat.repeatLater(task, NOW).repeat?.nextRunAt);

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
      const next = tasks.map((task) => models.repeat.resumeRepeat(task, NOW).repeat?.nextRunAt);

      // Assert
      expect(next).toEqual([at(10), at(300), undefined, undefined, undefined, undefined]);
    });
  });

  describe('describeRepeat', () => {
    it('tells the agent how the repeat stands', () => {
      // Act
      const lines = [
        models.repeat.describeRepeat(
          repeating({ nextRunAt: at(95), check: 'gh pr view 42', runs: 1 }),
          NOW,
        ),
        models.repeat.describeRepeat(repeating({ paused: true }), NOW),
        models.repeat.describeRepeat(repeating({}, { status: 'working' }), NOW),
        models.repeat.describeRepeat(
          repeating({ nextInSeconds: 3600 }, { status: 'working' }),
          NOW,
        ),
        models.repeat.describeRepeat(repeating({ nextRunAt: at(-5) }), NOW),
        models.repeat.describeRepeat(aTask(), NOW),
        models.repeat.describeRepeat(
          repeating({ nextRunAt: at(60), trigger: { kind: 'app', appId: 'a', command: 'b' } }),
          NOW,
        ),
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
      const said = models.repeat.waitText(seconds);

      // Assert
      expect(said).toBe(text);
    });
  });

  describe('event triggers', () => {
    const ON_EVENT = { sourceId: 's1', types: ['issue.opened'] };
    const schedule = (input: Partial<RepeatInput>, task: Task = aTask()) =>
      models.repeat.scheduleRepeat(
        task,
        { instruction: 'Look', everySeconds: 3600, ...input },
        NOW,
      );

    it('keeps the source, the types and the fields trimmed and once each, beside the schedule', () => {
      // Arrange & Act
      const [kept] = schedule({
        onEvent: {
          sourceId: ' s1 ',
          types: [' issue.opened ', 'issue.opened', ' ', 'pr.merged'],
          fields: [' label ', 'label'],
        },
      });
      const [bare] = schedule({ onEvent: ON_EVENT });

      // Assert
      expect([kept?.repeat.onEvent, bare?.repeat.onEvent]).toEqual([
        { sourceId: 's1', types: ['issue.opened', 'pr.merged'], fields: ['label'] },
        ON_EVENT,
      ]);
    });

    it.each([
      ['no type', { sourceId: 's1', types: [] }, 'Choose at least one event type'],
      ['only blank types', { sourceId: 's1', types: [' '] }, 'Choose at least one event type'],
      [
        'no source',
        { sourceId: ' ', types: ['t'] },
        'Choose the event source that starts a round.',
      ],
      [
        'too many types',
        { sourceId: 's1', types: Array.from({ length: 21 }, (_, i) => `t${i}`) },
        'Choose at most 20 event types.',
      ],
      [
        'too many fields',
        { sourceId: 's1', types: ['t'], fields: Array.from({ length: 31 }, (_, i) => `f${i}`) },
        'Let at most 30 fields through.',
      ],
      [
        'a very long type',
        { sourceId: 's1', types: ['t'.repeat(201)] },
        'Keep each event type and field under 200 characters.',
      ],
    ])('refuses an event trigger with %s', (_name, onEvent, message) => {
      // Arrange & Act
      const [, failure] = schedule({ onEvent });

      // Assert
      expect(failure).toEqual(new InvalidRepeatFailure(message));
    });

    it('keeps the rounds an hour the user chose, from 1 to 60, and none when none was chosen', () => {
      // Arrange & Act
      const [low] = schedule({ onEvent: { ...ON_EVENT, roundsPerHour: 1 } });
      const [high] = schedule({ onEvent: { ...ON_EVENT, roundsPerHour: 60 } });
      const [none] = schedule({ onEvent: ON_EVENT });

      // Assert
      expect([
        low?.repeat.onEvent?.roundsPerHour,
        high?.repeat.onEvent?.roundsPerHour,
        none?.repeat.onEvent,
      ]).toEqual([1, 60, ON_EVENT]);
    });

    it.each([0, 61, -1, 2.5, Number.NaN])('refuses %s rounds an hour', (roundsPerHour) => {
      // Arrange & Act
      const [, failure] = schedule({ onEvent: { ...ON_EVENT, roundsPerHour } });

      // Assert
      expect(failure).toEqual(
        new InvalidRepeatFailure('Allow between 1 and 60 event rounds an hour.'),
      );
    });

    it('keeps the conditions, their fields trimmed, beside the types', () => {
      // Arrange & Act
      const [kept] = schedule({
        onEvent: {
          ...ON_EVENT,
          conditions: [
            { field: ' label ', op: 'equals', value: 'bug' },
            { field: 'title', op: 'contains', value: ' crash ' },
          ],
        },
      });
      const [none] = schedule({ onEvent: { ...ON_EVENT, conditions: [] } });

      // Assert
      expect([kept?.repeat.onEvent?.conditions, none?.repeat.onEvent]).toEqual([
        [
          { field: 'label', op: 'equals', value: 'bug' },
          { field: 'title', op: 'contains', value: ' crash ' },
        ],
        ON_EVENT,
      ]);
    });

    it.each([
      [
        'more than five conditions',
        Array.from({ length: 6 }, (_, i) => ({
          field: `f${i}`,
          op: 'equals' as const,
          value: 'x',
        })),
        'Use at most 5 conditions.',
      ],
      [
        'a condition with no field',
        [{ field: ' ', op: 'equals' as const, value: 'x' }],
        'Give each condition a field and a value.',
      ],
      [
        'a condition with no value',
        [{ field: 'label', op: 'equals' as const, value: '' }],
        'Give each condition a field and a value.',
      ],
      [
        'a very long field',
        [{ field: 'f'.repeat(201), op: 'equals' as const, value: 'x' }],
        'Keep each condition’s field under 200 characters and its value under 200.',
      ],
      [
        'a very long value',
        [{ field: 'label', op: 'contains' as const, value: 'v'.repeat(201) }],
        'Keep each condition’s field under 200 characters and its value under 200.',
      ],
    ])('refuses an event trigger with %s', (_name, conditions, message) => {
      // Arrange & Act
      const [, failure] = schedule({ onEvent: { ...ON_EVENT, conditions } });

      // Assert
      expect(failure).toEqual(new InvalidRepeatFailure(message));
    });

    it('keeps the events’ own count when the repeat is scheduled again', () => {
      // Arrange
      const task = repeating({ onEvent: ON_EVENT, eventRuns: 3 });

      // Act
      const [again] = schedule({ onEvent: ON_EVENT }, task);

      // Assert
      expect(again?.repeat.eventRuns).toBe(3);
    });

    describe('takeEventRun', () => {
      const watching = (task: Partial<Task> = {}, repeat: Partial<TaskRepeat> = {}) =>
        repeating({ onEvent: ON_EVENT, nextRunAt: at(3000), rounds: [WORKED], ...repeat }, task);

      it('starts "[Event run 1]" with the instruction and the block, and leaves the next scheduled round where it was', () => {
        // Arrange
        const task = watching({ tokens: 500 });

        // Act
        const [run] = models.repeat.takeEventRun(task, '<<<block>>>', at(60));

        // Assert
        expect(run).toEqual({
          message: '[Event run 1] Check the inbox\n\n<<<block>>>',
          task: {
            ...task,
            eventRound: true,
            updatedAt: at(60),
            repeat: {
              ...task.repeat,
              eventRuns: 1,
              lastRunAt: at(60),
              rounds: [WORKED, { at: at(60), outcome: 'event' }],
              roundTokensFrom: 500,
            },
          },
        });
      });

      it('counts its own rounds apart from the scheduled ones', () => {
        // Arrange
        const task = watching({}, { eventRuns: 4, runs: 9 });

        // Act
        const [run] = models.repeat.takeEventRun(task, 'block', at(60));

        // Assert
        expect([
          run?.message.slice(0, 13),
          run?.task.repeat.runs,
          run?.task.repeat.eventRuns,
        ]).toEqual(['[Event run 5]', 9, 5]);
      });

      it.each([
        ['has no event trigger', repeating(), 'This task does not start on events.'],
        ['has no repeat', aTask(), 'This task does not start on events.'],
        [
          'is paused',
          watching({}, { paused: true }),
          'The repeat is paused: no round starts on events.',
        ],
        [
          'is in a turn',
          watching({ status: 'working' }),
          'A run starts only between turns; this task is working.',
        ],
        [
          'waits for the user’s reply',
          watching({ needsReply: [{ text: 'Which?', options: [] }] }),
          'The task waits for the user’s reply: no round starts.',
        ],
      ])('refuses when the task %s', (_name, task, message) => {
        // Arrange & Act
        const [, failure] = models.repeat.takeEventRun(task, 'block', at(60));

        // Assert
        expect(failure).toEqual(new InvalidRepeatFailure(message));
      });
    });

    describe('eventHoursOpen', () => {
      // Local time, as the office's hours are: a Saturday and a Monday of December 2026.
      const saturday = new Date(2026, 11, 12, 10, 0).toISOString();
      const monday = new Date(2026, 11, 14, 9, 0).toISOString();
      const workdays = { days: [1, 2, 3, 4, 5], from: 540, to: 1080 };

      it.each([
        ['has no office hours', repeating({ onEvent: ON_EVENT }), saturday, true],
        [
          'keeps hours that are closed',
          repeating({ onEvent: ON_EVENT, hours: workdays }),
          saturday,
          false,
        ],
        [
          'keeps hours that open now',
          repeating({ onEvent: ON_EVENT, hours: workdays }),
          monday,
          true,
        ],
        ['has no repeat', aTask(), saturday, true],
      ])('says whether a task that %s takes events at that moment', (_name, task, now, open) => {
        // Arrange & Act
        const result = models.repeat.eventHoursOpen(task, now);

        // Assert
        expect(result).toBe(open);
      });
    });

    describe('eventRoundReady', () => {
      it.each([
        ['is idle and starts on events', repeating({ onEvent: ON_EVENT }), true],
        ['is stopped', repeating({ onEvent: ON_EVENT }, { status: 'stopped' }), true],
        ['has no event trigger', repeating(), false],
        ['has no repeat', aTask(), false],
        ['is paused', repeating({ onEvent: ON_EVENT, paused: true }), false],
        ['is in a turn', repeating({ onEvent: ON_EVENT }, { status: 'working' }), false],
        [
          'waits for the user’s reply',
          repeating({ onEvent: ON_EVENT }, { needsReply: [{ text: 'Which?', options: [] }] }),
          false,
        ],
      ])('says whether a task that %s may start a round', (_name, task, ready) => {
        // Arrange & Act
        const result = models.repeat.eventRoundReady(task);

        // Assert
        expect(result).toBe(ready);
      });
    });

    it('drops the trigger and keeps the schedule', () => {
      // Arrange
      const task = repeating({ onEvent: ON_EVENT, eventRuns: 2 });

      // Act
      const dropped = models.repeat.dropEventTrigger(task, at(5));
      const untouched = models.repeat.dropEventTrigger(aTask(), at(5));

      // Assert
      expect([dropped.repeat, untouched.repeat]).toEqual([{ ...REPEAT, eventRuns: 2 }, undefined]);
    });

    describe('after an event round', () => {
      it('leaves the next scheduled round when it was due, and counts the round’s tokens', () => {
        // Arrange
        const event = { at: NOW, outcome: 'event' as const };
        const repeat = { ...REPEAT, rounds: [event], roundTokensFrom: 100, nextRunAt: at(3000) };

        // Act
        const kept = models.taskRepeatRounds.repeatAfterTurn(repeat, at(60), 400);
        const chosen = models.taskRepeatRounds.repeatAfterTurn(
          { ...repeat, nextInSeconds: 45 },
          at(60),
          400,
        );
        const none = models.taskRepeatRounds.repeatAfterTurn(
          { ...repeat, nextRunAt: undefined },
          at(60),
          400,
        );

        // Assert
        expect([kept, chosen.nextRunAt, none.nextRunAt]).toEqual([
          { ...REPEAT, rounds: [{ ...event, tokens: 300 }], nextRunAt: at(3000) },
          at(60 + 45),
          at(60 + 600),
        ]);
      });

      it('counts the interval from the turn’s end when a later turn follows an old event round', () => {
        // Arrange
        const event = { at: NOW, outcome: 'event' as const };
        const repeat = { ...REPEAT, rounds: [event], nextRunAt: at(3000) };

        // Act
        const next = models.taskRepeatRounds.repeatAfterTurn(repeat, at(60), 400);

        // Assert
        expect(next.nextRunAt).toBe(at(60 + 600));
      });
    });

    it('tells the agent that events start rounds, and that they run careful', () => {
      // Arrange & Act
      const text = models.repeat.describeRepeat(
        repeating({ onEvent: ON_EVENT, nextRunAt: at(60) }),
        NOW,
      );

      // Assert
      expect(text).toContain(
        'A round also starts when a matching event arrives; every round runs in careful mode.',
      );
    });

    it('counts several conditions in the plural', () => {
      // Arrange & Act
      const text = models.repeat.describeRepeat(
        repeating({
          onEvent: {
            ...ON_EVENT,
            conditions: [
              { field: 'label', op: 'equals', value: 'bug' },
              { field: 'env', op: 'equals', value: 'prod' },
            ],
          },
          nextRunAt: at(60),
        }),
        NOW,
      );

      // Assert
      expect(text).toContain('one whose data meets all 2 conditions;');
    });

    it('adds that conditions narrow the events, and that hours hold them, when it has them', () => {
      // Arrange & Act
      const text = models.repeat.describeRepeat(
        repeating({
          onEvent: { ...ON_EVENT, conditions: [{ field: 'label', op: 'equals', value: 'bug' }] },
          hours: { days: [1], from: 540, to: 1020 },
          nextRunAt: at(60),
        }),
        NOW,
      );

      // Assert
      expect(text).toContain(
        'A round also starts when a matching event arrives, one whose data meets all 1 condition; every round runs in careful mode. Events that arrive outside the office hours are held, and one round takes them when the hours open.',
      );
    });
  });

  describe('automations', () => {
    const schedule = (input: Partial<RepeatInput>) =>
      models.repeat.scheduleRepeat(
        aTask(),
        { instruction: 'Look', everySeconds: 60, ...input },
        NOW,
      );

    it('keeps a file trigger’s paths trimmed and once each, a failing-check trigger, and drops the plain schedule', () => {
      // Act
      const [files] = schedule({
        trigger: { kind: 'files', paths: [' src ', 'src', '', 'docs/a.md'] },
      });
      const [check] = schedule({ trigger: { kind: 'failingCheck', ruleId: ' rule-1 ' } });
      const [plain] = schedule({ trigger: { kind: 'schedule' } });
      const [app] = schedule({ trigger: { kind: 'app', appId: ' app-1 ', command: ' refresh ' } });

      // Assert
      expect([
        files?.repeat.trigger,
        check?.repeat.trigger,
        plain?.repeat.trigger,
        app?.repeat.trigger,
      ]).toEqual([
        { kind: 'files', paths: ['src', 'docs/a.md'] },
        { kind: 'failingCheck', ruleId: 'rule-1' },
        undefined,
        { kind: 'app', appId: 'app-1', command: 'refresh' },
      ]);
    });

    it.each([
      [
        { kind: 'app', appId: 'app-1', command: ' ' },
        'Choose the app command whose output starts a round.',
      ],
      [
        { kind: 'app', appId: ' ', command: 'refresh' },
        'Choose the app command whose output starts a round.',
      ],
      [{ kind: 'files', paths: [' '] }, "Watch 1 to 10 paths in the floor's folder."],
      [
        { kind: 'files', paths: Array.from({ length: 11 }, (_, index) => `p${index}`) },
        "Watch 1 to 10 paths in the floor's folder.",
      ],
      [
        { kind: 'files', paths: ['/etc'] },
        "Give each path inside the floor's folder, as it is written from there.",
      ],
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
      expect({
        hours: kept?.repeat.hours,
        failures: failures.map((failure) => failure?.message),
      }).toEqual({
        hours: { days: [1, 5], from: 540, to: 1020 },
        failures: failures.map(
          () => 'Office hours need at least one day and a start before their end.',
        ),
      });
    });

    it('lists every changed file when there was nothing to compare with', () => {
      // Act
      const [run] = models.repeat.takeRepeatRun(
        repeating({ nextRunAt: NOW, trigger: { kind: 'files', paths: ['src'] } }),
        NOW,
        {
          checkResult: 'src/a.ts\t1:1',
        },
      );

      // Assert
      expect(run?.message).toBe(
        '[Scheduled run 3] Check the inbox\n\nThese files changed since the last look:\n- src/a.ts',
      );
    });

    it('notes missed rounds only once one was missed, at most ten', () => {
      // Act
      const notes = [
        models.repeat.noteMissedRounds(repeating(), NOW).repeat?.rounds,
        models.repeat.noteMissedRounds(repeating({ nextRunAt: at(-599) }), NOW).repeat?.rounds,
        models.repeat.noteMissedRounds(repeating({ nextRunAt: at(-600 * 50) }), NOW).repeat?.rounds
          ?.length,
      ];

      // Assert
      expect(notes).toEqual([undefined, undefined, MAX_MISSED_ROUNDS]);
    });

    it('lists the paths that changed between two looks, at most twenty', () => {
      // Act
      const many = Array.from(
        { length: 25 },
        (_, index) => `f${String(index).padStart(2, '0')}\t1`,
      ).join('\n');
      const paths = [
        models.repeat.changedPaths('a\t1\nb\t1', 'a\t2\nc\t1'),
        models.repeat.changedPaths('', many).length,
      ];

      // Assert
      expect(paths).toEqual([['a', 'b', 'c'], 20]);
    });

    it('tells the agent what starts its rounds and the hours they keep', () => {
      // Act
      const lines = [
        models.repeat.describeRepeat(
          repeating({ nextRunAt: at(60), trigger: { kind: 'files', paths: ['src', 'docs'] } }),
          NOW,
        ),
        models.repeat.describeRepeat(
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
