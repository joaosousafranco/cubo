import { Fail, mock } from '@jsfsi-core/ts-crossplatform';
import { aTask } from '../../../../test/builders';
import { FakeCheckCommands } from '../../../../test/FakeCheckCommands';
import { TestModels } from '../../../../test/TestModels';
import { flush, testOffice } from '../../../../test/TestOffice';
import { TEST_NOW } from '../../../../test/TestSystem';
import { EventPin } from '../../models/EventPin';
import { InvalidRepeatFailure } from '../../models/InvalidRepeatFailure';
import { InvalidTaskFailure } from '../../models/InvalidTaskFailure';
import type { TaskRepeat } from '../../models/Repeat';
import { RepeatSkippedFailure } from '../../models/RepeatSkippedFailure';
import type { Task } from '../../models/Task';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
import type { AppsService } from '../apps-service/AppsService';
import type { TasksService } from '../tasks-service/TasksService';
import {
  CHECK_TIMEOUT_MS,
  EVENT_AUTOMATION_HELD,
  EVENT_FLOOR_HELD,
  TaskRepeats,
} from './TaskRepeats';

const models = new TestModels();

const at = (seconds: number) => new Date(Date.parse(TEST_NOW) + seconds * 1000).toISOString();

const WORKED = { at: TEST_NOW, outcome: 'worked' } as const;

const REPEAT: TaskRepeat = {
  instruction: 'Check the inbox',
  everySeconds: 600,
  paused: false,
  runs: 0,
  quietRuns: 0,
};

const repeating = (repeat: Partial<TaskRepeat> = {}, task: Partial<Task> = {}) =>
  aTask({ status: 'idle', sessionId: 'old', ...task, repeat: { ...REPEAT, ...repeat } });

async function office(tasks: Task[] = [aTask({ status: 'idle' })]) {
  const test = testOffice({ tasks });
  await test.tasksService.recover();
  return test;
}

describe('TaskRepeats', () => {
  describe('schedule', () => {
    it('repeats the task and tells the user', async () => {
      // Arrange
      const test = await office();

      // Act
      const [task] = test.repeats.schedule('task-1', {
        instruction: 'Check the inbox',
        everySeconds: 600,
      });

      // Assert
      expect({
        saved: test.journal.get('task-1')?.repeat,
        returned: task?.repeat,
        notice: test.notices.list()[0],
      }).toEqual({
        saved: { ...REPEAT, nextRunAt: at(600) },
        returned: { ...REPEAT, nextRunAt: at(600) },
        notice: expect.objectContaining({
          kind: 'repeating',
          taskId: 'task-1',
          title: 'Fix the bug',
          staffId: 'staff-1',
          everySeconds: 600,
          instruction: 'Check the inbox',
        }),
      });
    });

    it('names nobody when the task has no person yet', async () => {
      // Arrange
      const test = await office([aTask({ status: 'idle', staffId: undefined })]);

      // Act
      test.repeats.schedule('task-1', { instruction: 'Check', everySeconds: 60 });

      // Assert
      expect(test.notices.list()[0]).not.toHaveProperty('staffId');
    });

    it('refuses an unknown task or a repeat out of bounds, telling nobody', async () => {
      // Arrange
      const test = await office();

      // Act
      const [, unknown] = test.repeats.schedule('nope', { instruction: 'Check', everySeconds: 60 });
      const [, invalid] = test.repeats.schedule('task-1', {
        instruction: 'Check',
        everySeconds: 1,
      });

      // Assert
      expect([unknown, invalid, test.notices.list()]).toEqual([
        new TaskNotFoundFailure('nope'),
        expect.any(InvalidRepeatFailure),
        [],
      ]);
    });
  });

  describe('changing a repeat', () => {
    it('sets the next run, pauses, resumes and stops', async () => {
      // Arrange
      const test = await office([repeating()]);
      const repeatOf = () => test.journal.get('task-1')?.repeat;

      // Act
      test.repeats.nextIn('task-1', 90);
      const next = repeatOf();
      test.repeats.pause('task-1', true, 'user');
      const paused = repeatOf();
      test.repeats.pause('task-1', false, 'user');
      const resumed = repeatOf();
      test.repeats.stop('task-1', 'user');

      // Assert
      expect([next?.nextRunAt, paused?.paused, resumed?.nextRunAt, repeatOf()]).toEqual([
        at(90),
        true,
        at(600),
        undefined,
      ]);
    });

    it('lets an agent change a repeat, but never end or pause one that starts on events', async () => {
      // Arrange
      const ON_EVENT = { sourceId: 's1', types: ['issue.opened'] };
      const test = await office([
        repeating({ onEvent: ON_EVENT, paused: true }),
        repeating({}, { id: 'task-2' }),
      ]);

      // Act
      const [, stopHeld] = test.repeats.stop('task-1', 'agent');
      const [, pauseHeld] = test.repeats.pause('task-1', true, 'agent');
      const [, closeHeld] = test.repeats.mayEnd('task-1', 'agent');
      const [resumed] = test.repeats.pause('task-1', false, 'agent');
      const [stopped] = test.repeats.stop('task-2', 'agent');
      const [byUser] = test.repeats.mayEnd('task-1', 'user');

      // Assert
      expect({
        held: [stopHeld, pauseHeld, closeHeld],
        resumed: resumed?.repeat?.paused,
        stopped: stopped?.repeat,
        byUser,
        kept: test.journal.get('task-1')?.repeat?.onEvent,
      }).toEqual({
        held: [
          new InvalidRepeatFailure(EVENT_AUTOMATION_HELD),
          new InvalidRepeatFailure(EVENT_AUTOMATION_HELD),
          new InvalidRepeatFailure(EVENT_AUTOMATION_HELD),
        ],
        resumed: false,
        stopped: undefined,
        byUser: undefined,
        kept: ON_EVENT,
      });
    });

    it('keeps the rounds an hour and the rest of the trigger when an agent reschedules, whatever it passes', async () => {
      // Arrange
      const trigger = { sourceId: 's1', types: ['issue.opened'], roundsPerHour: 2 };
      const test = await office([repeating({ onEvent: trigger })]);

      // Act
      test.repeats.schedule('task-1', { instruction: 'Look again', everySeconds: 900 });

      // Assert
      expect(test.journal.get('task-1')?.repeat?.onEvent).toEqual(trigger);
    });

    it('lets an agent close a floor only when none of its tasks starts on events', async () => {
      // Arrange
      const test = await office([
        repeating({ onEvent: { sourceId: 's1', types: ['issue.opened'] } }, { floorId: 'floor-1' }),
        repeating({}, { id: 'task-2', floorId: 'floor-2' }),
      ]);

      // Act
      const [, agentHeld] = test.repeats.mayCloseFloor('floor-1', 'agent');
      const [agentFree] = test.repeats.mayCloseFloor('floor-2', 'agent');
      const [byUser] = test.repeats.mayCloseFloor('floor-1', 'user');

      // Assert
      expect({ agentHeld, agentFree, byUser }).toEqual({
        agentHeld: new InvalidRepeatFailure(EVENT_FLOOR_HELD),
        agentFree: undefined,
        byUser: undefined,
      });
    });

    it('saves nothing when a pause changes nothing, and refuses what it cannot change', async () => {
      // Arrange
      const test = await office([repeating({ paused: true })]);
      const before = test.journal.get('task-1');

      // Act
      const [same] = test.repeats.pause('task-1', true, 'user');
      const [, unknown] = test.repeats.stop('nope', 'user');
      const [, invalid] = test.repeats.nextIn('task-1', 5);

      // Assert
      expect([same === before, unknown, invalid]).toEqual([
        true,
        new TaskNotFoundFailure('nope'),
        expect.any(InvalidRepeatFailure),
      ]);
    });

    it('tells how the repeat stands', async () => {
      // Arrange
      const test = await office([repeating({ nextRunAt: at(120) })]);

      // Act
      const [status] = test.repeats.status('task-1');
      const [, unknown] = test.repeats.status('nope');

      // Assert
      expect([status, unknown]).toEqual([
        'This task repeats every 10 minutes: "Check the inbox". The next run is in 2 minutes. 0 runs have started so far.',
        new TaskNotFoundFailure('nope'),
      ]);
    });
  });

  describe('runDue', () => {
    it('sends each due run to its task as a message, and leaves the others', async () => {
      // Arrange
      const test = await office([
        repeating({ nextRunAt: TEST_NOW, runs: 2 }),
        repeating({ nextRunAt: at(1) }, { id: 'task-2' }),
        repeating({ nextRunAt: TEST_NOW }, { id: 'task-3', status: 'closed' }),
      ]);

      // Act
      const started = await test.repeats.runDue();
      await flush();

      // Assert
      expect({
        started,
        prompts: test.runtime.sessions.map((session) => session.prompts),
        repeat: test.journal.get('task-1')?.repeat,
      }).toEqual({
        started: 1,
        prompts: [
          [
            '[This is run 3 of a repeating task: work you did by hand in an earlier run comes again. If it gives the same answer every time, script it.]\n\n[Scheduled run 3] Check the inbox',
          ],
        ],
        repeat: { ...REPEAT, runs: 3, lastRunAt: TEST_NOW, rounds: [WORKED], roundTokensFrom: 0 },
      });
    });

    it('runs the check first in the task’s folder, and sends what it printed', async () => {
      // Arrange
      const test = await office([repeating({ nextRunAt: TEST_NOW, check: 'gh pr view 42' })]);
      test.checks.prints('open, 1 vote');

      // Act
      await test.repeats.runDue();
      await flush();

      // Assert
      expect({ calls: test.checks.calls, prompt: test.runtime.lastSession.prompts[0] }).toEqual({
        calls: [{ command: 'gh pr view 42', cwd: '/work/orders-api', timeoutMs: CHECK_TIMEOUT_MS }],
        prompt:
          '[Scheduled run 1] Check the inbox\n\nThe check `gh pr view 42` printed this, which changed since the last run:\nopen, 1 vote',
      });
    });

    it('checks in the task’s worktree when it has one', async () => {
      // Arrange
      const worktree = {
        repository: '/work/orders-api',
        path: '/wt/task-1',
        branch: 'xp/task-1',
        base: 'main',
      };
      const test = await office([
        repeating({ nextRunAt: TEST_NOW, check: 'git log -1' }, { worktree }),
      ]);
      test.checks.prints('abc');

      // Act
      await test.repeats.runDue();

      // Assert
      expect(test.checks.calls[0]?.cwd).toBe('/wt/task-1');
    });

    const noPushes = {
      kind: 'limit',
      limitOn: 'command',
      title: 'No pushes',
      text: 'git push',
    } as const;
    const REFUSAL =
      'The office refused this, not the user: the limit “No pushes” stops it. Do not try to get around it.';
    /** The turn the last run started is over, and the next run is due. */
    const dueAgain = (test: Awaited<ReturnType<typeof office>>) => {
      const task = test.journal.get('task-1')!;
      test.journal.save({
        ...task,
        status: 'idle',
        repeat: { ...task.repeat!, nextRunAt: TEST_NOW },
      });
    };

    it('does not run a check a limit denies now, and tells the task why once', async () => {
      // Arrange
      const test = await office([
        repeating({ nextRunAt: TEST_NOW, check: 'git push origin', checkLast: 'pushed' }),
      ]);
      await test.rules.add(noPushes);

      // Act
      const first = await test.repeats.runDue();
      await flush();
      dueAgain(test);
      const second = await test.repeats.runDue();
      await flush();

      // Assert
      expect({
        started: [first, second],
        calls: test.checks.calls,
        prompts: test.runtime.sessions.flatMap((session) => session.prompts),
        quietRuns: test.journal.get('task-1')?.repeat?.quietRuns,
        next: test.journal.get('task-1')?.repeat?.nextRunAt,
      }).toEqual({
        started: [1, 0],
        calls: [],
        prompts: [
          expect.stringContaining(
            `[Scheduled run 1] Check the inbox\n\nThe check \`git push origin\` did not run. ${REFUSAL}`,
          ),
        ],
        quietRuns: 1,
        next: at(1200),
      });
    });

    it('runs the check again once no limit denies it', async () => {
      // Arrange
      const test = await office([repeating({ nextRunAt: TEST_NOW, check: 'git push origin' })]);
      const [limit] = await test.rules.add(noPushes);
      await test.repeats.runDue();
      await flush();
      test.rules.remove(limit!.id);
      test.checks.prints('pushed');
      dueAgain(test);

      // Act
      await test.repeats.runDue();
      await flush();

      // Assert
      expect({
        commands: test.checks.calls.map((call) => call.command),
        last: test.journal.get('task-1')?.repeat?.checkLast,
      }).toEqual({ commands: ['git push origin'], last: 'pushed' });
    });

    it('takes a check that prints a leading NUL for what it printed, not for a refusal', async () => {
      // Arrange
      const test = await office([repeating({ nextRunAt: TEST_NOW, check: 'npm run inbox' })]);
      test.checks.prints('\0\0two new');

      // Act
      await test.repeats.runDue();
      await flush();

      // Assert
      expect(test.runtime.lastSession.prompts[0]).toContain(
        'The check `npm run inbox` printed this, which changed since the last run:\ntwo new',
      );
    });

    it('skips a run whose check printed the same as last time, and checks again later', async () => {
      // Arrange
      const test = await office([
        repeating({ nextRunAt: TEST_NOW, check: 'gh pr view 42', checkLast: 'open' }),
      ]);
      test.checks.prints('open');

      // Act
      const started = await test.repeats.runDue();
      await flush();

      // Assert
      expect({
        started,
        sessions: test.runtime.sessions.length,
        repeat: test.journal.get('task-1')?.repeat,
      }).toEqual({
        started: 0,
        sessions: 0,
        repeat: {
          ...REPEAT,
          check: 'gh pr view 42',
          checkLast: 'open',
          quietRuns: 1,
          nextRunAt: at(1200),
          rounds: [{ at: TEST_NOW, outcome: 'quiet' }],
        },
      });
    });

    it('runs as without a check when the check fails or the floor is gone', async () => {
      // Arrange
      const test = await office([
        repeating({ nextRunAt: TEST_NOW, check: 'broken' }),
        repeating({ nextRunAt: TEST_NOW, check: 'ls' }, { id: 'task-2', floorId: 'gone' }),
      ]);
      test.checks.prints(undefined);

      // Act
      const started = await test.repeats.runDue();

      // Assert
      expect({ started, calls: test.checks.calls.length }).toEqual({ started: 2, calls: 1 });
    });

    it('starts no run when the task changed while its check ran', async () => {
      // Arrange
      const test = await office([
        repeating({ nextRunAt: TEST_NOW, check: 'ls' }),
        repeating({ nextRunAt: TEST_NOW, check: 'ls' }, { id: 'task-2' }),
      ]);
      test.checks.hold();
      const ticking = test.repeats.runDue();
      await flush();

      // Act
      test.journal.save({ ...test.journal.get('task-1')!, status: 'working' });
      test.journal.remove('task-2');
      test.checks.release();
      const started = await ticking;

      // Assert
      expect(started).toBe(0);
    });

    it('does nothing in a tick that comes while the last one still works', async () => {
      // Arrange
      const test = await office([repeating({ nextRunAt: TEST_NOW, check: 'ls' })]);
      test.checks.hold();
      test.checks.prints('a');
      const first = test.repeats.runDue();
      await flush();

      // Act
      const second = await test.repeats.runDue();
      test.checks.release();

      // Assert
      expect([second, await first]).toEqual([0, 1]);
    });

    it('puts the next run one interval away when the message cannot go', async () => {
      // Arrange
      const test = await office([repeating({ nextRunAt: TEST_NOW })]);
      const refusing = new TaskRepeats(
        test.journal,
        mock<TasksService>({ send: async () => Fail(new InvalidTaskFailure('no')) }),
        new FakeCheckCommands(),
        test.floors,
        test.notices,
        test.clock,
        test.stamps,
        test.rules,
        test.apps,
        models.repeat,
        models.taskLifecycle,
      );

      // Act
      const started = await refusing.runDue();

      // Assert
      expect({ started, repeat: test.journal.get('task-1')?.repeat }).toEqual({
        started: 0,
        repeat: {
          ...REPEAT,
          runs: 1,
          lastRunAt: TEST_NOW,
          nextRunAt: at(600),
          rounds: [WORKED],
          roundTokensFrom: 0,
        },
      });
    });

    it('keeps no next run for a task that went away before its message was refused', async () => {
      // Arrange
      const test = await office([repeating({ nextRunAt: TEST_NOW })]);
      const refusing = new TaskRepeats(
        test.journal,
        mock<TasksService>({
          send: async (taskId: string) => {
            test.journal.remove(taskId);
            return Fail(new InvalidTaskFailure('no'));
          },
        }),
        new FakeCheckCommands(),
        test.floors,
        test.notices,
        test.clock,
        test.stamps,
        test.rules,
        test.apps,
        models.repeat,
        models.taskLifecycle,
      );

      // Act
      const started = await refusing.runDue();

      // Assert
      expect([started, test.journal.get('task-1')]).toEqual([0, undefined]);
    });
  });

  describe('runNow', () => {
    it('starts the next run before its time, without its check', async () => {
      // Arrange
      const test = await office([repeating({ nextRunAt: at(500), check: 'ls' })]);

      // Act
      const [, failure] = await test.repeats.runNow('task-1');
      await flush();

      // Assert
      expect({
        failure,
        prompts: test.runtime.lastSession.prompts,
        calls: test.checks.calls,
      }).toEqual({
        failure: undefined,
        prompts: ['[Scheduled run 1] Check the inbox'],
        calls: [],
      });
    });

    it('refuses an unknown task, a turn under way, and a run already starting', async () => {
      // Arrange
      const test = await office([
        repeating(),
        repeating({ nextRunAt: TEST_NOW, check: 'ls' }, { id: 'task-2' }),
      ]);
      // The office stops the turns it finds under way when it starts, so this one starts after.
      test.journal.save({ ...test.journal.get('task-1')!, status: 'working' });
      test.checks.hold();
      test.checks.prints('a');
      const ticking = test.repeats.runDue();
      await flush();

      // Act
      const [, unknown] = await test.repeats.runNow('nope');
      const [, working] = await test.repeats.runNow('task-1');
      const [, busy] = await test.repeats.runNow('task-2');
      test.checks.release();
      await ticking;

      // Assert
      expect([unknown, working?.constructor, busy]).toEqual([
        new TaskNotFoundFailure('nope'),
        InvalidRepeatFailure,
        new RepeatSkippedFailure('task-2', 'busy'),
      ]);
    });
  });

  describe('events', () => {
    const ON_EVENT = { sourceId: 's1', types: ['issue.opened'] };
    const BLOCK = '<<<EVENT DATA 7f3a9c>>>\nthe events\n<<<END EVENT DATA 7f3a9c>>>';

    it('starts "[Event run 1]" with the instruction and the block, and leaves the next scheduled round at its time', async () => {
      // Arrange
      const test = await office([repeating({ onEvent: ON_EVENT, nextRunAt: at(3000) })]);

      // Act
      const [, failure] = await test.repeats.runEvent('task-1', BLOCK);
      await flush();

      // Assert
      const { repeat } = test.journal.get('task-1')!;
      expect({
        failure,
        prompt: test.runtime.lastSession.prompts[0],
        eventRuns: repeat?.eventRuns,
        nextRunAt: repeat?.nextRunAt,
        outcome: repeat?.rounds?.at(-1)?.outcome,
      }).toEqual({
        failure: undefined,
        prompt: `[Event run 1] Check the inbox\n\n${BLOCK}`,
        eventRuns: 1,
        nextRunAt: at(3000),
        outcome: 'event',
      });
    });

    it('runs the scheduled round when it falls due, as it does today', async () => {
      // Arrange
      const test = await office([repeating({ onEvent: ON_EVENT, nextRunAt: at(3000) })]);
      await test.repeats.runEvent('task-1', BLOCK);
      await flush();
      test.journal.save({ ...test.journal.get('task-1')!, status: 'idle' });
      test.clock.set(at(3000));

      // Act
      const started = await test.repeats.runDue();
      await flush();

      // Assert
      expect([started, test.runtime.lastSession.prompts.at(-1)]).toEqual([
        1,
        '[Scheduled run 1] Check the inbox',
      ]);
    });

    it('lets a file trigger gate the scheduled round, and an event start its own', async () => {
      // Arrange
      const files = { kind: 'files' as const, paths: ['inbox'] };
      const test = await office([
        repeating({
          onEvent: ON_EVENT,
          trigger: files,
          nextRunAt: TEST_NOW,
          checkLast: 'inbox\t1:1',
        }),
      ]);
      test.stamps.listing = 'inbox\t1:1';

      // Act
      const quiet = await test.repeats.runDue();
      const [, failure] = await test.repeats.runEvent('task-1', BLOCK);
      await flush();

      // Assert
      expect([quiet, failure, test.runtime.lastSession.prompts[0]]).toEqual([
        0,
        undefined,
        `[Event run 1] Check the inbox\n\n${BLOCK}`,
      ]);
    });

    it('starts only one round of an automation at a time, and none for a task that is gone or not ready', async () => {
      // Arrange
      const test = await office([
        repeating({ onEvent: ON_EVENT }),
        repeating({}, { id: 'task-2' }),
      ]);
      test.journal.save({ ...test.journal.get('task-1')!, status: 'working' });

      // Act
      const [, notFound] = await test.repeats.runEvent('nope', BLOCK);
      const [, working] = await test.repeats.runEvent('task-1', BLOCK);
      const [, plain] = await test.repeats.runEvent('task-2', BLOCK);

      // Assert
      expect([notFound, working?.constructor, plain?.constructor]).toEqual([
        new TaskNotFoundFailure('nope'),
        InvalidRepeatFailure,
        InvalidRepeatFailure,
      ]);
    });

    it('answers busy while a scheduled round of the same automation is starting', async () => {
      // Arrange
      const test = await office([
        repeating({ onEvent: ON_EVENT, nextRunAt: TEST_NOW, check: 'ls' }),
      ]);
      test.checks.hold();
      test.checks.prints('a');
      const ticking = test.repeats.runDue();
      await flush();

      // Act
      const [, busy] = await test.repeats.runEvent('task-1', BLOCK);
      test.checks.release();
      await ticking;

      // Assert
      expect(busy).toEqual(new RepeatSkippedFailure('task-1', 'busy'));
    });

    it('keeps the event trigger when the person’s schedule tool sets the repeat again', async () => {
      // Arrange
      const test = await office([
        repeating({ onEvent: { ...ON_EVENT, fields: ['label'] }, eventRuns: 2 }),
      ]);

      // Act
      test.repeats.schedule('task-1', { instruction: 'Look again', everySeconds: 900 });
      test.repeats.nextIn('task-1', 120);

      // Assert
      const { repeat } = test.journal.get('task-1')!;
      expect([repeat?.instruction, repeat?.onEvent, repeat?.eventRuns]).toEqual([
        'Look again',
        { ...ON_EVENT, fields: ['label'] },
        2,
      ]);
    });

    it('keeps the office hours the user set when the person’s schedule tool sets the repeat again or gives other hours', async () => {
      // Arrange
      const workdays = { days: [1, 2, 3, 4, 5], from: 540, to: 1080 };
      const test = await office([repeating({ onEvent: ON_EVENT, hours: workdays })]);

      // Act
      test.repeats.schedule('task-1', { instruction: 'Look again', everySeconds: 900 });
      const cleared = test.journal.get('task-1')!.repeat?.hours;
      test.repeats.schedule('task-1', {
        instruction: 'Look again',
        everySeconds: 900,
        hours: { days: [0, 1, 2, 3, 4, 5, 6], from: 0, to: 1440 },
      });

      // Assert
      expect([cleared, test.journal.get('task-1')!.repeat?.hours]).toEqual([workdays, workdays]);
    });

    it('still takes the hours the person’s schedule tool gives an automation that starts on no event', async () => {
      // Arrange
      const hours = { days: [1], from: 540, to: 1080 };
      const test = await office([repeating({ hours: { days: [2], from: 60, to: 120 } })]);

      // Act
      test.repeats.schedule('task-1', { instruction: 'Look', everySeconds: 900, hours });

      // Assert
      expect(test.journal.get('task-1')!.repeat?.hours).toEqual(hours);
    });

    it('keeps a task that ran an event round careful when its trigger goes, and on its next scheduled round', async () => {
      // Arrange
      const test = await office([repeating({ onEvent: ON_EVENT }, { eventRound: true })]);
      const pin = () =>
        new EventPin().stateOf(test.journal.get('task-1')!, (id) => test.journal.get(id));

      // Act
      test.repeats.removeEventTrigger('s1', 'Source');
      const afterSource = [test.journal.get('task-1')!.repeat?.onEvent, pin()];
      await test.repeats.runNow('task-1');
      await flush();

      // Assert
      expect({
        afterSource,
        afterRound: pin(),
        mark: test.journal.get('task-1')!.eventRound,
      }).toEqual({
        afterSource: [undefined, 'careful'],
        afterRound: 'careful',
        mark: true,
      });
    });

    it('takes the event trigger away when the user edits it out, and sets one when the user edits it in', async () => {
      // Arrange
      const test = await office([repeating({ onEvent: ON_EVENT })]);

      // Act
      test.repeats.edit('task-1', { instruction: 'Check the inbox', everySeconds: 600 });
      const removed = test.journal.get('task-1')!.repeat?.onEvent;
      test.repeats.edit('task-1', {
        instruction: 'Check the inbox',
        everySeconds: 600,
        onEvent: ON_EVENT,
      });

      // Assert
      expect([removed, test.journal.get('task-1')!.repeat?.onEvent]).toEqual([undefined, ON_EVENT]);
    });

    it('strips the trigger of each automation that used a removed source, keeps their schedules and tells the user', async () => {
      // Arrange
      const test = await office([
        repeating({ onEvent: ON_EVENT }),
        repeating({ onEvent: { ...ON_EVENT, sourceId: 's2' } }, { id: 'task-2' }),
        repeating({}, { id: 'task-3', staffId: undefined }),
        repeating({ onEvent: ON_EVENT }, { id: 'task-4', staffId: undefined }),
      ]);

      // Act
      test.repeats.removeEventTrigger('s1', 'Tracker');

      // Assert
      expect({
        triggers: ['task-1', 'task-2', 'task-3', 'task-4'].map(
          (id) => test.journal.get(id)!.repeat?.onEvent?.sourceId,
        ),
        every: test.journal.get('task-1')!.repeat?.everySeconds,
        notices: test.notices
          .list()
          .map((notice) => [
            notice.kind,
            'taskId' in notice && notice.taskId,
            'staffId' in notice && notice.staffId,
          ]),
      }).toEqual({
        triggers: [undefined, 's2', undefined, undefined],
        every: 600,
        notices: expect.arrayContaining([
          ['eventTriggerRemoved', 'task-1', 'staff-1'],
          ['eventTriggerRemoved', 'task-4', false],
        ]),
      });
    });
  });

  describe('resume', () => {
    it('runs a repeat whose run was cut off soon after the office starts, and leaves the others', async () => {
      // Arrange
      const test = await office([
        repeating({}, { status: 'working' }), // the office stopped it when it started
        repeating({ nextRunAt: at(300) }, { id: 'task-2' }),
        aTask({ id: 'task-3', status: 'idle' }),
      ]);
      const untouched = [test.journal.get('task-2'), test.journal.get('task-3')];

      // Act
      test.repeats.resume();

      // Assert
      expect({
        cutOff: test.journal.get('task-1')?.repeat?.nextRunAt,
        untouched: [test.journal.get('task-2'), test.journal.get('task-3')],
      }).toEqual({ cutOff: at(10), untouched });
    });
  });

  describe('automations', () => {
    it('notes the rounds missed while the office slept, and catches up for them with one run', async () => {
      // Arrange
      const test = await office([repeating({ nextRunAt: at(-1800) })]);

      // Act
      const started = await test.repeats.runDue();
      await flush();

      // Assert
      expect({
        started,
        prompts: test.runtime.sessions.map((session) => session.prompts.length),
        rounds: test.journal
          .get('task-1')
          ?.repeat?.rounds?.map((round) => [round.at, round.outcome]),
      }).toEqual({
        started: 1,
        prompts: [1],
        rounds: [
          [at(-1800), 'missed'],
          [at(-1200), 'missed'],
          [at(-600), 'missed'],
          [TEST_NOW, 'worked'],
        ],
      });
    });

    it('keeps a round due outside office hours until they open, and runs one inside them', async () => {
      // Arrange
      const sundays = { days: [0], from: 540, to: 600 };
      const always = { days: [0, 1, 2, 3, 4, 5, 6], from: 0, to: 1440 };
      const test = await office([
        repeating({ nextRunAt: TEST_NOW, hours: sundays }),
        repeating({ nextRunAt: TEST_NOW, hours: always }, { id: 'task-2' }),
      ]);
      const opening = new Date(2026, 11, 13, 9, 0).toISOString();

      // Act
      const started = await test.repeats.runDue();

      // Assert
      expect({ started, waiting: test.journal.get('task-1')?.repeat?.nextRunAt }).toEqual({
        started: 1,
        waiting: opening,
      });
    });

    it('starts a file trigger’s round only once files changed, saying which', async () => {
      // Arrange
      const files = { kind: 'files' as const, paths: ['src'] };
      const test = await office([repeating({ nextRunAt: TEST_NOW, trigger: files })]);
      test.stamps.listing = 'src/a.ts\t1:1\nsrc/b.ts\t1:1';
      const first = await test.repeats.runDue();
      test.journal.save({
        ...test.journal.get('task-1')!,
        repeat: { ...test.journal.get('task-1')!.repeat!, nextRunAt: TEST_NOW },
      });
      test.stamps.listing = 'src/a.ts\t2:5\nsrc/b.ts\t1:1\nsrc/c.ts\t1:1';

      // Act
      const second = await test.repeats.runDue();
      await flush();

      // Assert
      expect({
        first,
        second,
        looked: test.stamps.looked,
        prompt: test.runtime.lastSession.prompts[0],
        rounds: test.journal.get('task-1')?.repeat?.rounds?.map((round) => round.outcome),
      }).toEqual({
        first: 0,
        second: 1,
        looked: [
          { root: '/work/orders-api', paths: ['src'] },
          { root: '/work/orders-api', paths: ['src'] },
        ],
        prompt:
          '[Scheduled run 1] Check the inbox\n\nThese files changed since the last look:\n- src/a.ts\n- src/c.ts',
        rounds: ['quiet', 'worked'],
      });
    });

    it('watches the floor’s folder for a file trigger, not the task’s own copy', async () => {
      // Arrange
      const files = { kind: 'files' as const, paths: ['inbox'] };
      const copy = { taskId: 'task-1', source: '/work/orders-api', path: '/data/copies/task-1' };
      const test = await office([repeating({ nextRunAt: TEST_NOW, trigger: files }, { copy })]);
      test.stamps.listings.set('/work/orders-api', 'inbox/a.txt\t1:1');
      test.stamps.listings.set('/data/copies/task-1', 'inbox/a.txt\t1:1');
      await test.repeats.runDue();
      const again = () =>
        test.journal.save({
          ...test.journal.get('task-1')!,
          repeat: { ...test.journal.get('task-1')!.repeat!, nextRunAt: TEST_NOW },
        });

      // Act
      again();
      test.stamps.listings.set('/data/copies/task-1', 'inbox/a.txt\t2:2\ninbox/b.txt\t2:2');
      const changedInCopy = await test.repeats.runDue();
      again();
      test.stamps.listings.set('/work/orders-api', 'inbox/a.txt\t1:1\ninbox/new.pdf\t3:3');
      const changedInFloor = await test.repeats.runDue();
      await flush();

      // Assert
      expect({
        changedInCopy,
        changedInFloor,
        roots: [...new Set(test.stamps.looked.map((look) => look.root))],
        prompt: test.runtime.lastSession.prompts[0],
      }).toEqual({
        changedInCopy: 0,
        changedInFloor: 1,
        roots: ['/work/orders-api'],
        prompt: expect.stringContaining('- inbox/new.pdf'),
      });
    });

    it('watches the floor’s checkout for a file trigger when the task works in a worktree', async () => {
      // Arrange
      const files = { kind: 'files' as const, paths: ['inbox'] };
      const worktree = {
        repository: '/work/orders-api',
        path: '/wt/task-1',
        branch: 'xp/task-1',
        base: 'main',
      };
      const test = await office([repeating({ nextRunAt: TEST_NOW, trigger: files }, { worktree })]);
      test.stamps.listings.set('/work/orders-api', 'inbox/a.txt\t1:1');
      test.stamps.listings.set('/wt/task-1', 'inbox/a.txt\t1:1');
      await test.repeats.runDue();
      test.journal.save({
        ...test.journal.get('task-1')!,
        repeat: { ...test.journal.get('task-1')!.repeat!, nextRunAt: TEST_NOW },
      });
      test.stamps.listings.set('/wt/task-1', 'inbox/a.txt\t2:2');
      test.stamps.listings.set('/work/orders-api', 'inbox/a.txt\t1:1\ninbox/new.pdf\t3:3');

      // Act
      const started = await test.repeats.runDue();
      await flush();

      // Assert
      expect({
        started,
        roots: [...new Set(test.stamps.looked.map((look) => look.root))],
        prompt: test.runtime.lastSession.prompts[0],
      }).toEqual({
        started: 1,
        roots: ['/work/orders-api'],
        prompt: expect.stringContaining('- inbox/new.pdf'),
      });
    });

    it('only takes a baseline on the first look of a file trigger, then fires on a change in any of its paths', async () => {
      // Arrange
      const files = { kind: 'files' as const, paths: ['inbox', 'docs', 'notes.md'] };
      const test = await office([repeating({ nextRunAt: TEST_NOW, trigger: files })]);
      test.stamps.listing = 'inbox/a.txt\t1:1\ndocs/x.md\t1:1\nnotes.md\t1:1';
      const due = () =>
        test.journal.save({
          ...test.journal.get('task-1')!,
          status: 'idle',
          repeat: { ...test.journal.get('task-1')!.repeat!, nextRunAt: TEST_NOW },
        });
      const baseline = await test.repeats.runDue();
      due();
      const unchanged = await test.repeats.runDue();
      due();
      test.stamps.listing = 'inbox/a.txt\t1:1\ndocs/x.md\t1:1\nnotes.md\t9:9';

      // Act
      const changed = await test.repeats.runDue();
      await flush();

      // Assert
      expect({
        baseline,
        unchanged,
        changed,
        paths: test.stamps.looked.map((look) => look.paths),
        prompt: test.runtime.lastSession.prompts[0],
      }).toEqual({
        baseline: 0,
        unchanged: 0,
        changed: 1,
        paths: [files.paths, files.paths, files.paths],
        prompt: expect.stringContaining('These files changed since the last look:\n- notes.md'),
      });
    });

    it('looks at no files, and runs the round as without a trigger, when the floor has no folder or is gone', async () => {
      // Arrange
      const files = { kind: 'files' as const, paths: ['inbox'] };
      const test = await office([
        repeating({ nextRunAt: TEST_NOW, trigger: files }),
        repeating({ nextRunAt: TEST_NOW, trigger: files }, { id: 'task-2', floorId: 'gone' }),
      ]);
      test.floors.save({ ...(await test.floors.get('floor-1'))[0]!, path: '' });
      test.stamps.listing = 'inbox/a.txt\t1:1';

      // Act
      const started = await test.repeats.runDue();

      // Assert
      expect({ started, looked: test.stamps.looked }).toEqual({ started: 2, looked: [] });
    });

    it('keeps running a failing-check trigger in the task’s own folder', async () => {
      // Arrange
      const copy = { taskId: 'task-1', source: '/work/orders-api', path: '/data/copies/task-1' };
      const test = await office([repeating({}, { copy })]);
      const [rule] = await test.rules.add({ kind: 'check', title: 'Tests', text: 'npm test' });
      test.repeats.schedule('task-1', {
        instruction: 'Fix the build',
        everySeconds: 60,
        trigger: { kind: 'failingCheck', ruleId: rule!.id },
      });
      test.journal.save({
        ...test.journal.get('task-1')!,
        repeat: { ...test.journal.get('task-1')!.repeat!, nextRunAt: TEST_NOW },
      });
      test.checks.prints('ok');

      // Act
      await test.repeats.runDue();

      // Assert
      expect({ calls: test.checks.calls, looked: test.stamps.looked }).toEqual({
        calls: [{ command: 'npm test', cwd: '/data/copies/task-1', timeoutMs: CHECK_TIMEOUT_MS }],
        looked: [],
      });
    });

    it('starts a failing-check round when the floor’s check fails, and stays quiet while it passes or fails the same', async () => {
      // Arrange
      const test = await office();
      const [rule] = await test.rules.add({ kind: 'check', title: 'Tests', text: 'npm test' });
      const failing = { kind: 'failingCheck' as const, ruleId: rule!.id };
      test.repeats.schedule('task-1', {
        instruction: 'Fix the build',
        everySeconds: 60,
        trigger: failing,
      });
      const due = () =>
        test.journal.save({
          ...test.journal.get('task-1')!,
          repeat: { ...test.journal.get('task-1')!.repeat!, nextRunAt: TEST_NOW },
        });
      test.checks.prints('ok');
      due();
      const passing = await test.repeats.runDue();
      due();
      const failed = await test.repeats.runDue();
      await flush();
      test.journal.save({ ...test.journal.get('task-1')!, status: 'idle' });
      due();

      // Act
      const same = await test.repeats.runDue();

      // Assert
      expect({
        passing,
        failed,
        same,
        command: test.checks.calls.map((call) => call.command),
        prompt: test.runtime.lastSession.prompts[0],
      }).toEqual({
        passing: 0,
        failed: 1,
        same: 0,
        command: ['npm test', 'npm test', 'npm test'],
        prompt: expect.stringContaining(
          "[Scheduled run 1] Fix the build\n\nThe floor's check fails:\nThe check did not succeed.",
        ),
      });
    });

    /** An automation that starts when a floor's check fails, its next round due. */
    const failingCheck = async (rule: { floorId?: string; off?: boolean } = {}) => {
      const test = await office();
      const [check] = await test.rules.add({ kind: 'check', title: 'Tests', text: 'npm test' });
      test.repeats.schedule('task-1', {
        instruction: 'Fix the build',
        everySeconds: 60,
        trigger: { kind: 'failingCheck', ruleId: check!.id },
      });
      if (rule.off) test.rules.update(check!.id, { off: true });
      if (rule.floorId) test.rules.update(check!.id, { floorId: rule.floorId });
      const due = () => {
        const task = test.journal.get('task-1')!;
        test.journal.save({
          ...task,
          status: 'idle',
          repeat: { ...task.repeat!, nextRunAt: TEST_NOW },
        });
      };
      due();
      return { test, due };
    };

    it('does not run a failing-check trigger’s command a limit denies, tells the task why once and backs off', async () => {
      // Arrange
      const { test, due } = await failingCheck();
      await test.rules.add({ kind: 'limit', limitOn: 'command', title: 'No tests', text: 'npm' });

      // Act
      const first = await test.repeats.runDue();
      await flush();
      due();
      const second = await test.repeats.runDue();
      await flush();

      // Assert
      const prompts = test.runtime.sessions.flatMap((session) => session.prompts);
      expect({
        started: [first, second],
        calls: test.checks.calls,
        prompts,
        quietRuns: test.journal.get('task-1')?.repeat?.quietRuns,
        next: test.journal.get('task-1')?.repeat?.nextRunAt,
      }).toEqual({
        started: [1, 0],
        calls: [],
        prompts: [
          expect.stringContaining(
            "[Scheduled run 1] Fix the build\n\nThe floor's check did not run. The office refused this, not the user: the limit “No tests” stops it. Do not try to get around it.",
          ),
        ],
        quietRuns: 1,
        next: at(120),
      });
      expect(prompts[0]).not.toContain('check fails');
    });

    it.each([
      ['is switched off', { off: true }],
      ['belongs to another floor', { floorId: 'floor-2' }],
    ])('does not run a failing-check trigger’s command when its rule %s', async (_, rule) => {
      // Arrange
      const { test } = await failingCheck(rule);

      // Act
      const started = await test.repeats.runDue();

      // Assert
      expect({ started, calls: test.checks.calls }).toEqual({ started: 1, calls: [] });
    });

    it.each([
      [
        'a repeat’s check',
        false,
        'The check `curl http://127.0.0.1:4517/api/snapshot` did not run.',
      ],
      ['a failing-check trigger', true, "The floor's check did not run."],
    ])(
      'does not run the command of %s that names the office’s address, and tells the task why once',
      async (_, triggered, said) => {
        // Arrange
        const line = 'curl http://127.0.0.1:4517/api/snapshot';
        const test = await office();
        test.addresses.listening([4517], ['127.0.0.1']);
        const [rule] = await test.rules.add({ kind: 'check', title: 'Snapshot', text: line });
        test.repeats.schedule('task-1', {
          instruction: 'Look',
          everySeconds: 60,
          ...(triggered
            ? { trigger: { kind: 'failingCheck' as const, ruleId: rule!.id } }
            : { check: line }),
        });
        const due = () => {
          const task = test.journal.get('task-1')!;
          test.journal.save({
            ...task,
            status: 'idle',
            repeat: { ...task.repeat!, nextRunAt: TEST_NOW },
          });
        };

        // Act
        due();
        const first = await test.repeats.runDue();
        await flush();
        due();
        const second = await test.repeats.runDue();
        await flush();

        // Assert
        expect({
          started: [first, second],
          calls: test.checks.calls,
          prompts: test.runtime.sessions.flatMap((session) => session.prompts),
          next: test.journal.get('task-1')?.repeat?.nextRunAt,
        }).toEqual({
          started: [1, 0],
          calls: [],
          prompts: [
            expect.stringContaining(
              `[Scheduled run 1] Look\n\n${said} The office's own console is not open to agents.`,
            ),
          ],
          next: at(120),
        });
      },
    );

    it('tells the task once when a limit denies the app’s command, and backs off', async () => {
      // Arrange
      const test = await office();
      test.appFolders.write(
        '/apps/notes',
        'APP.md',
        '---\nname: notes\ndescription: Notes.\n---\n## Refresh\nRun: npm run notes',
      );
      const [app] = await test.apps.install('floor-1', '/apps/notes', {
        page: false,
        lead: false,
        tools: false,
        automations: true,
        commands: ['refresh'],
      });
      test.repeats.schedule('task-1', {
        instruction: 'Write the notes',
        everySeconds: 60,
        trigger: { kind: 'app', appId: app!.id, command: 'refresh' },
      });
      await test.rules.add({ kind: 'limit', limitOn: 'command', title: 'No notes', text: 'notes' });
      const due = () => {
        const task = test.journal.get('task-1')!;
        test.journal.save({
          ...task,
          status: 'idle',
          repeat: { ...task.repeat!, nextRunAt: TEST_NOW },
        });
      };

      // Act
      due();
      const first = await test.repeats.runDue();
      await flush();
      due();
      const second = await test.repeats.runDue();
      await flush();

      // Assert
      expect({
        started: [first, second],
        calls: test.appCommands.calls,
        prompts: test.runtime.sessions.flatMap((session) => session.prompts),
        next: test.journal.get('task-1')?.repeat?.nextRunAt,
      }).toEqual({
        started: [1, 0],
        calls: [],
        prompts: [
          expect.stringContaining(
            "[Scheduled run 1] Write the notes\n\nThe app's command printed this, which changed since the last round:\nThe command did not succeed:\nThe office refused this, not the user: the limit “No notes” stops it. Do not try to get around it.",
          ),
        ],
        next: at(120),
      });
    });

    it('starts a round when an app’s command prints something new, quiet while it prints the same', async () => {
      // Arrange
      const test = await office();
      test.appFolders.write(
        '/apps/notes',
        'APP.md',
        '---\nname: notes\ndescription: Notes.\n---\n## Refresh\nRun: npm run notes',
      );
      const grants = {
        page: false,
        lead: false,
        tools: false,
        automations: true,
        commands: ['refresh'],
      };
      const [app] = await test.apps.install('floor-1', '/apps/notes', grants);
      const trigger = { kind: 'app' as const, appId: app!.id, command: 'refresh' };
      const [, scheduled] = test.repeats.schedule('task-1', {
        instruction: 'Write the notes',
        everySeconds: 60,
        trigger,
      });
      const due = () =>
        test.journal.save({
          ...test.journal.get('task-1')!,
          repeat: { ...test.journal.get('task-1')!.repeat!, nextRunAt: TEST_NOW },
        });
      test.appCommands.prints('v1', 'v1');
      due();
      const first = await test.repeats.runDue();
      await flush();
      test.journal.save({ ...test.journal.get('task-1')!, status: 'idle' });
      due();

      // Act
      const same = await test.repeats.runDue();

      // Assert
      expect({ scheduled, first, same, prompt: test.runtime.lastSession.prompts[0] }).toEqual({
        scheduled: undefined,
        first: 1,
        same: 0,
        prompt: expect.stringContaining(
          "[Scheduled run 1] Write the notes\n\nThe app's command printed this, which changed since the last round:\nv1",
        ),
      });
    });

    it('refuses an app trigger automations may not run, and runs as without it once it may not', async () => {
      // Arrange
      const trigger = { kind: 'app' as const, appId: 'gone', command: 'refresh' };
      const test = await office([repeating({ nextRunAt: TEST_NOW, trigger }, { id: 'task-2' })]);
      const without = new TaskRepeats(
        test.journal,
        test.tasksService,
        new FakeCheckCommands(),
        test.floors,
        test.notices,
        test.clock,
        test.stamps,
        test.rules,
        mock<AppsService>({
          steppable: () => false,
          step: async () => Fail(new InvalidRepeatFailure('gone')),
        }),
        models.repeat,
        models.taskLifecycle,
      );

      // Act
      const [, refused] = test.repeats.schedule('task-2', {
        instruction: 'Go',
        everySeconds: 60,
        trigger,
      });
      const [, refusedWithout] = without.schedule('task-2', {
        instruction: 'Go',
        everySeconds: 60,
        trigger,
      });
      const started = await test.repeats.runDue();
      await flush();
      test.journal.save({
        ...test.journal.get('task-2')!,
        status: 'idle',
        repeat: { ...test.journal.get('task-2')!.repeat!, nextRunAt: TEST_NOW },
      });
      const startedWithout = await without.runDue();

      // Assert
      expect({
        refused,
        refusedWithout,
        started,
        startedWithout,
        calls: test.appCommands.calls,
      }).toEqual({
        refused: new InvalidRepeatFailure('That app command may not run in automations.'),
        refusedWithout: new InvalidRepeatFailure('That app command may not run in automations.'),
        started: 1,
        startedWithout: 1,
        calls: [],
      });
    });

    it('refuses a failing-check trigger without such a check, and runs as without one once it is gone', async () => {
      // Arrange
      const test = await office([
        repeating(
          { nextRunAt: TEST_NOW, trigger: { kind: 'failingCheck', ruleId: 'gone' } },
          { id: 'task-2' },
        ),
      ]);

      // Act
      const [, refused] = test.repeats.schedule('task-2', {
        instruction: 'Fix it',
        everySeconds: 60,
        trigger: { kind: 'failingCheck', ruleId: 'gone' },
      });
      const started = await test.repeats.runDue();

      // Assert
      expect({ refused, started, calls: test.checks.calls }).toEqual({
        refused: new InvalidRepeatFailure('That check is not one of the floor’s rules any more.'),
        started: 1,
        calls: [],
      });
    });
  });

  describe('editing an automation', () => {
    it('checks an automation before its task starts: what it does, how often and its trigger', async () => {
      // Arrange
      const test = await office();
      await test.rules.load();
      const [rule] = await test.rules.add({ kind: 'check', title: 'Tests', text: 'npm test' });

      // Act
      const checked = [
        test.repeats.validate({ instruction: 'Fix it', everySeconds: 60 }),
        test.repeats.validate({
          instruction: 'Fix it',
          everySeconds: 60,
          trigger: { kind: 'failingCheck', ruleId: rule!.id },
        }),
        test.repeats.validate({ instruction: ' ', everySeconds: 60 }),
        test.repeats.validate({
          instruction: 'Fix it',
          everySeconds: 60,
          trigger: { kind: 'failingCheck', ruleId: 'gone' },
        }),
      ].map(([, failure]) => failure?.message);

      // Assert
      expect(checked).toEqual([
        undefined,
        undefined,
        'Say what to do at each run.',
        'That check is not one of the floor’s rules any more.',
      ]);
    });

    it('changes what it does, how often, its trigger and hours, keeping its rounds and a pause', async () => {
      // Arrange
      const test = await office([
        repeating({ paused: true, runs: 3, rounds: [WORKED] }),
        repeating({}, { id: 'task-2' }),
      ]);
      const hours = { days: [1, 2, 3, 4, 5], from: 540, to: 1050 };

      // Act
      const [paused] = test.repeats.edit('task-1', {
        instruction: 'Look again',
        everySeconds: 120,
        trigger: { kind: 'files', paths: ['src'] },
        hours,
      });
      const [running] = test.repeats.edit('task-2', {
        instruction: 'Look again',
        everySeconds: 120,
      });

      // Assert
      expect({
        paused: paused?.repeat,
        running: running?.repeat,
        notices: test.notices.list(),
      }).toEqual({
        paused: {
          instruction: 'Look again',
          everySeconds: 120,
          paused: true,
          runs: 3,
          quietRuns: 0,
          trigger: { kind: 'files', paths: ['src'] },
          hours,
          rounds: [WORKED],
        },
        running: expect.objectContaining({
          instruction: 'Look again',
          paused: false,
          nextRunAt: at(120),
        }),
        notices: [],
      });
    });

    it('refuses to edit a task that is gone, one that does not repeat, a trigger whose check is gone, or bad input', async () => {
      // Arrange
      const test = await office([repeating(), aTask({ id: 'plain', status: 'idle' })]);

      // Act
      const failures = [
        test.repeats.edit('gone', { instruction: 'x', everySeconds: 60 }),
        test.repeats.edit('plain', { instruction: 'x', everySeconds: 60 }),
        test.repeats.edit('task-1', {
          instruction: 'x',
          everySeconds: 60,
          trigger: { kind: 'failingCheck', ruleId: 'gone' },
        }),
        test.repeats.edit('task-1', { instruction: 'x', everySeconds: 5 }),
      ].map(([, failure]) => failure);

      // Assert
      expect(failures).toEqual([
        new TaskNotFoundFailure('gone'),
        new InvalidRepeatFailure('This task does not repeat.'),
        new InvalidRepeatFailure('That check is not one of the floor’s rules any more.'),
        new InvalidRepeatFailure(
          'Choose a whole number of seconds between 30 and 86400 (a day); 5 is out of range.',
        ),
      ]);
    });
  });
});
