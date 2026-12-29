import { TestModels } from '../../../test/TestModels';
import { InvalidTaskFailure } from './InvalidTaskFailure';
import { InvalidTaskTransitionFailure } from './InvalidTaskTransitionFailure';
import { MessageAlreadySentFailure } from './MessageAlreadySentFailure';
import type { PermissionRequest, Task, TaskStatus } from './Task';

const models = new TestModels();

const NOW = '2026-12-11T10:00:00.000Z';
const LATER = '2026-12-11T10:05:00.000Z';

function newTask(overrides: Partial<Task> = {}): Task {
  const [task] = models.taskLifecycle.createTask({
    id: 'task-1',
    floorId: 'floor-1',
    staffId: 'staff-1',
    agentTypeId: 'software-engineer',
    harnessId: 'claude-code',
    prompt: 'Fix the VAT rounding\nDetails follow',
    runMode: 'manual',
    now: NOW,
  });
  return { ...task!, ...overrides };
}

const REQUEST: PermissionRequest = {
  id: 'perm-1',
  title: 'Run npm test',
  toolKind: 'execute',
  options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
  requestedAt: NOW,
};

describe('TaskLifecycle', () => {
  describe('createTask', () => {
    const INPUT_BASE = {
      id: 't',
      floorId: 'f',
      agentTypeId: 'software-engineer',
      harnessId: 'h',
      prompt: 'Do it',
      runMode: 'manual' as const,
      now: NOW,
    };

    it('creates a queued task titled after the first line of the prompt', () => {
      expect(newTask()).toEqual({
        id: 'task-1',
        floorId: 'floor-1',
        staffId: 'staff-1',
        agentTypeId: 'software-engineer',
        harnessId: 'claude-code',
        title: 'Fix the VAT rounding',
        prompt: 'Fix the VAT rounding\nDetails follow',
        runMode: 'manual',
        status: 'queued',
        createdAt: NOW,
        updatedAt: NOW,
        turns: 0,
        queuedMessages: [],
        plan: [],
      });
    });

    it('creates a task that waits for the first free person of its type', () => {
      // Act
      const [task] = models.taskLifecycle.createTask({
        id: 't',
        floorId: 'f',
        agentTypeId: 'software-engineer',
        harnessId: 'h',
        prompt: 'Do it',
        runMode: 'manual',
        now: NOW,
      });

      // Assert
      expect({ staffId: task?.staffId, has: task ? 'staffId' in task : true }).toEqual({
        staffId: undefined,
        has: false,
      });
    });

    it('creates a sub-task and a task started from another, and tells a sub-task apart', () => {
      // Act
      const [sub] = models.taskLifecycle.createTask({ ...INPUT_BASE, parentTaskId: 'task-0' });
      const [started] = models.taskLifecycle.createTask({ ...INPUT_BASE, startedFrom: 'task-0' });

      // Assert
      expect({
        sub: [sub?.parentTaskId, sub && models.taskLifecycle.isSubTask(sub)],
        started: [started?.startedFrom, started && models.taskLifecycle.isSubTask(started)],
      }).toEqual({ sub: ['task-0', true], started: ['task-0', false] });
    });

    it('remembers the floor director who gave a task for the user', () => {
      // Act
      const [given] = models.taskLifecycle.createTask({
        ...INPUT_BASE,
        givenByDirector: { staffId: 'staff-9', name: 'Dora' },
      });
      const [plain] = models.taskLifecycle.createTask(INPUT_BASE);

      // Assert
      expect([given?.givenByDirector, plain ? 'givenByDirector' in plain : true]).toEqual([
        { staffId: 'staff-9', name: 'Dora' },
        false,
      ]);
    });

    it('remembers the app whose lead a task was handed to', () => {
      // Act
      const [byApp] = models.taskLifecycle.createTask({
        ...INPUT_BASE,
        startedByApp: 'project-pulse',
      });
      const [plain] = models.taskLifecycle.createTask(INPUT_BASE);

      // Assert
      expect([byApp?.startedByApp, plain?.startedByApp]).toEqual(['project-pulse', undefined]);
    });

    it('keeps the questions a reply asks on an idle task only, until its next turn', () => {
      // Arrange
      const questions = [{ text: 'Update the docs too?', options: [] }];
      const idle = newTask({ status: 'idle' });

      // Act
      const asked = models.taskLifecycle.askForReply(idle, questions, LATER);
      const busy = models.taskLifecycle.askForReply(
        newTask({ status: 'working' }),
        questions,
        LATER,
      );
      const nothing = models.taskLifecycle.askForReply(idle, [], LATER);
      const [next] = models.taskLifecycle.turnStarted(asked, LATER);

      // Assert
      expect({
        asked: [asked.needsReply, asked.updatedAt],
        busy: busy.needsReply,
        nothing,
        next: next?.needsReply,
      }).toEqual({ asked: [questions, LATER], busy: undefined, nothing: idle, next: undefined });
    });

    it('gives a waiting task its person', () => {
      // Act
      const task = models.taskLifecycle.assignTask(
        newTask({ staffId: undefined }),
        'staff-2',
        LATER,
      );

      // Assert
      expect({ staffId: task.staffId, updatedAt: task.updatedAt }).toEqual({
        staffId: 'staff-2',
        updatedAt: LATER,
      });
    });

    it('takes the short name the office inferred, cleaned up', () => {
      // Act
      const [task] = models.taskLifecycle.giveName(
        newTask(),
        '**Name:** "VAT rounding fix."',
        LATER,
      );

      // Assert
      expect({ title: task?.title, updatedAt: task?.updatedAt }).toEqual({
        title: 'VAT rounding fix',
        updatedAt: LATER,
      });
    });

    it('refuses a name without words', () => {
      // Act
      const [, failure] = models.taskLifecycle.giveName(newTask(), ' ** ', LATER);

      // Assert
      expect(failure).toEqual(new InvalidTaskFailure('A task name needs at least one word.'));
    });

    it('refuses an empty prompt', () => {
      const [, failure] = models.taskLifecycle.createTask({
        id: 't',
        floorId: 'f',
        staffId: 's',
        agentTypeId: 'software-engineer',
        harnessId: 'h',
        prompt: '  \n ',
        runMode: 'manual',
        now: NOW,
      });

      expect(failure).toEqual(new InvalidTaskFailure('A task needs a prompt.'));
    });
  });

  describe('titleFrom', () => {
    it('shortens a long first line with an ellipsis', () => {
      const title = models.taskLifecycle.titleFrom(`${'word '.repeat(30)}`);

      expect(title.length).toBeLessThanOrEqual(80);
      expect(title.endsWith('…')).toBe(true);
    });
  });

  describe('lifecycle', () => {
    it('keeps the digest of the instructions the session was opened with', () => {
      // Arrange
      const [starting] = models.taskLifecycle.markStarting(newTask(), LATER);

      // Act
      const [opened] = models.taskLifecycle.sessionOpened(
        starting!,
        'session-1',
        { modes: [], models: [] },
        LATER,
        'digest-1',
      );

      // Assert
      expect(opened!.instructionsDigest).toBe('digest-1');
    });

    it('runs from queued to idle through a permission request', () => {
      const [starting] = models.taskLifecycle.markStarting(newTask(), LATER);
      const [opened] = models.taskLifecycle.sessionOpened(
        starting!,
        'session-1',
        { modes: [], models: [] },
        LATER,
        'digest',
      );
      const [working] = models.taskLifecycle.turnStarted(opened!, LATER);
      const [waiting] = models.taskLifecycle.permissionRequested(working!, REQUEST, LATER);
      const [resumed] = models.taskLifecycle.permissionSettled(waiting!, LATER);
      const [idle] = models.taskLifecycle.turnEnded(resumed!, LATER);

      expect(starting!.status).toBe('starting');
      expect(opened!.sessionId).toBe('session-1');
      expect(working).toEqual({ ...opened!, status: 'working', turns: 1, updatedAt: LATER });
      expect(waiting!.pendingPermission).toEqual(REQUEST);
      expect(resumed!.pendingPermission).toBeUndefined();
      expect(idle!.status).toBe('idle');
    });

    it('opens its session under a card asked while it opened, and goes on waiting', () => {
      // Arrange
      const [starting] = models.taskLifecycle.markStarting(newTask(), LATER);
      const [waiting] = models.taskLifecycle.permissionRequested(starting!, REQUEST, LATER);

      // Act
      const [opened] = models.taskLifecycle.sessionOpened(
        waiting!,
        'session-1',
        { modes: [], models: [] },
        LATER,
        'digest',
      );

      // Assert
      expect(opened).toEqual({
        ...waiting!,
        sessionId: 'session-1',
        controls: { modes: [], models: [] },
        instructionsDigest: 'digest',
      });
    });

    it('waits on a question asked while it starts, and goes on starting once it is answered', () => {
      // Arrange
      const [starting] = models.taskLifecycle.markStarting(newTask(), LATER);

      // Act
      const [waiting] = models.taskLifecycle.permissionRequested(starting!, REQUEST, LATER);
      const [settled] = models.taskLifecycle.permissionSettled(waiting!, LATER);

      // Assert
      expect({ waiting: waiting!.pendingPermission, status: settled!.status }).toEqual({
        waiting: { ...REQUEST, beforeSession: true },
        status: 'starting',
      });
    });

    it('starts another turn from idle', () => {
      const [working] = models.taskLifecycle.turnStarted(
        newTask({ status: 'idle', turns: 1 }),
        LATER,
      );

      expect(working!.turns).toBe(2);
    });

    it('clears a previous failure when it starts again', () => {
      const failed = newTask({
        status: 'failed',
        failure: { reason: 'connection', message: 'gone' },
      });

      const [starting] = models.taskLifecycle.markStarting(failed, LATER);

      expect(starting!.failure).toBeUndefined();
    });

    it('forgets the office stopped it by shutting down once it starts again', () => {
      const interrupted = newTask({ status: 'stopped', interruptedAt: LATER });

      const [starting] = models.taskLifecycle.markStarting(interrupted, LATER);

      expect(starting!.interruptedAt).toBeUndefined();
    });

    it('stops an active task and drops its queued messages', () => {
      const [stopped] = models.taskLifecycle.taskStopped(
        newTask({ status: 'waiting', pendingPermission: REQUEST, queuedMessages: ['more'] }),
        LATER,
      );

      expect(stopped!.status).toBe('stopped');
      expect(stopped!.pendingPermission).toBeUndefined();
      expect(stopped!.queuedMessages).toEqual([]);
    });

    it('stops a task the person cancelled, and says so until it starts again', () => {
      // Arrange
      const starting = newTask({ status: 'starting', queuedMessages: ['more'] });

      // Act
      const [cancelled] = models.taskLifecycle.taskCancelled(starting, LATER);
      const [restarted] = models.taskLifecycle.markStarting(cancelled!, LATER);

      // Assert
      expect({
        status: cancelled!.status,
        cancelledAt: cancelled!.cancelledAt,
        queuedMessages: cancelled!.queuedMessages,
        restarted: restarted!.cancelledAt,
      }).toEqual({
        status: 'stopped',
        cancelledAt: LATER,
        queuedMessages: [],
        restarted: undefined,
      });
    });

    it('refuses to cancel a task that is not active', () => {
      // Arrange
      const closed = newTask({ status: 'closed' });

      // Act
      const [, failure] = models.taskLifecycle.taskCancelled(closed, LATER);

      // Assert
      expect(failure).toBeInstanceOf(InvalidTaskTransitionFailure);
    });

    it('fails with the reason', () => {
      const [failed] = models.taskLifecycle.taskFailed(
        newTask({ status: 'starting' }),
        { reason: 'authentication', message: 'Sign in' },
        LATER,
      );

      expect(failed!.status).toBe('failed');
      expect(failed!.failure).toEqual({ reason: 'authentication', message: 'Sign in' });
    });

    it('hands an idle task over to the next agent type, waiting for a free person with a session of their own', () => {
      // Arrange
      const idle = newTask({
        status: 'idle',
        sessionId: 'session-1',
        controls: { modes: [], models: [] },
        usage: { used: 1, size: 10 },
        review: { since: NOW, summary: 'Done', checks: [] },
      });

      // Act
      const [queued] = models.taskLifecycle.handTaskOver(
        idle,
        { id: 'tester', harnessId: 'gemini' },
        LATER,
      );

      // Assert
      expect(queued).toEqual({
        ...newTask(),
        staffId: undefined,
        agentTypeId: 'tester',
        harnessId: 'gemini',
        status: 'queued',
        updatedAt: LATER,
      });
    });

    it('closes a task that is not running', () => {
      const [closed] = models.taskLifecycle.closeTask(newTask({ status: 'idle' }), LATER);

      expect(closed!.status).toBe('closed');
      expect(closed!.closedAt).toBe(LATER);
    });

    it.each<[string, (task: Task) => unknown, TaskStatus]>([
      ['start', (t) => models.taskLifecycle.markStarting(t, LATER), 'working'],
      ['start', (t) => models.taskLifecycle.markStarting(t, LATER), 'closed'],
      [
        'open session',
        (t) =>
          models.taskLifecycle.sessionOpened(t, 's', { modes: [], models: [] }, LATER, 'digest'),
        'idle',
      ],
      ['start a turn', (t) => models.taskLifecycle.turnStarted(t, LATER), 'working'],
      [
        'request permission',
        (t) => models.taskLifecycle.permissionRequested(t, REQUEST, LATER),
        'idle',
      ],
      ['settle permission', (t) => models.taskLifecycle.permissionSettled(t, LATER), 'working'],
      ['end a turn', (t) => models.taskLifecycle.turnEnded(t, LATER), 'idle'],
      ['stop', (t) => models.taskLifecycle.taskStopped(t, LATER), 'closed'],
      [
        'fail',
        (t) => models.taskLifecycle.taskFailed(t, { reason: 'turn', message: 'x' }, LATER),
        'queued',
      ],
      ['close', (t) => models.taskLifecycle.closeTask(t, LATER), 'working'],
      [
        'hand over',
        (t) => models.taskLifecycle.handTaskOver(t, { id: 'tester', harnessId: 'gemini' }, LATER),
        'working',
      ],
    ])('refuses to %s from the wrong status', (action, act, status) => {
      const [, failure] = act(newTask({ status })) as [Task, InvalidTaskTransitionFailure];

      expect(failure).toEqual(new InvalidTaskTransitionFailure('task-1', status, action));
    });
  });

  describe('an event round', () => {
    it.each([
      ['the turn ends', (t: Task) => models.taskLifecycle.turnEnded(t, LATER)],
      ['the task is stopped', (t: Task) => models.taskLifecycle.taskStopped(t, LATER)],
      [
        'the task fails',
        (t: Task) => models.taskLifecycle.taskFailed(t, { reason: 'turn', message: 'x' }, LATER),
      ],
    ])('keeps the careful mark of an event round when %s', (_when, end) => {
      // Arrange
      const inRound = newTask({ status: 'working', eventRound: true });
      const [permitted] = models.taskLifecycle.permissionRequested(inRound, REQUEST, LATER);
      const [settled] = models.taskLifecycle.permissionSettled(permitted!, LATER);

      // Act
      const [ended] = end(settled!);

      // Assert
      expect([settled!.eventRound, ended!.eventRound]).toEqual([true, true]);
    });
  });

  describe('prioritiseTask', () => {
    it('makes a queued task the next to start, until it starts', () => {
      // Arrange
      const queued = newTask();

      // Act
      const [prioritised] = models.taskLifecycle.prioritiseTask(queued, LATER);
      const [starting] = models.taskLifecycle.markStarting(prioritised!, LATER);

      // Assert
      expect({ prioritised, starting: starting!.prioritisedAt }).toEqual({
        prioritised: { ...queued, prioritisedAt: LATER, updatedAt: LATER },
        starting: undefined,
      });
    });

    it('refuses a task that is not waiting in the queue', () => {
      // Act
      const [, failure] = models.taskLifecycle.prioritiseTask(
        newTask({ status: 'working' }),
        LATER,
      );

      // Assert
      expect(failure).toEqual(new InvalidTaskTransitionFailure('task-1', 'working', 'prioritise'));
    });
  });

  describe('state queries', () => {
    it('knows active, open and restartable tasks', () => {
      expect(models.taskLifecycle.isActive(newTask({ status: 'working' }))).toBe(true);
      expect(models.taskLifecycle.isActive(newTask({ status: 'idle' }))).toBe(false);
      expect(models.taskLifecycle.isOpen(newTask({ status: 'closed' }))).toBe(false);
      expect(models.taskLifecycle.isOpen(newTask({ status: 'stopped' }))).toBe(true);
      expect(models.taskLifecycle.canRestart(newTask({ status: 'failed' }))).toBe(true);
      expect(models.taskLifecycle.canRestart(newTask({ status: 'stopped' }))).toBe(true);
      expect(models.taskLifecycle.canRestart(newTask({ status: 'idle' }))).toBe(false);
    });
  });

  describe('controlsOf', () => {
    it('gives the session controls the task knows about', () => {
      // Arrange
      const controls = { modes: [{ id: 'plan', name: 'Plan' }], currentModeId: 'plan', models: [] };

      // Act
      const result = models.taskLifecycle.controlsOf(newTask({ controls }));

      // Assert
      expect(result).toEqual(controls);
    });

    it('gives empty controls before a session opened', () => {
      // Act
      const result = models.taskLifecycle.controlsOf(newTask());

      // Assert
      expect(result).toEqual({ modes: [], models: [] });
    });
  });

  describe('messages', () => {
    it('queues messages and hands them over once', () => {
      const [withOne] = models.taskLifecycle.queueMessage(newTask(), ' check the tests ', LATER);
      const [withTwo] = models.taskLifecycle.queueMessage(withOne!, 'and lint', LATER);

      const { task, messages } = models.taskLifecycle.takeQueuedMessages(withTwo!);

      expect(messages).toEqual(['check the tests', 'and lint']);
      expect(task.queuedMessages).toEqual([]);
    });

    it('refuses an empty message', () => {
      const [, failure] = models.taskLifecycle.queueMessage(newTask(), '  ', LATER);

      expect(failure).toEqual(new InvalidTaskFailure('A message needs some text.'));
    });

    describe('unqueueMessage', () => {
      const queued = () => newTask({ queuedMessages: ['one', 'two', 'one'] });

      it('removes the message at the index', () => {
        const [task] = models.taskLifecycle.unqueueMessage(queued(), 1, 'two', LATER);

        expect(task).toEqual({ ...queued(), queuedMessages: ['one', 'one'], updatedAt: LATER });
      });

      it('removes exactly one of two equal messages', () => {
        const [task] = models.taskLifecycle.unqueueMessage(queued(), 2, 'one', LATER);

        expect(task!.queuedMessages).toEqual(['one', 'two']);
      });

      it.each([
        ['out of range', 5, 'one'],
        ['negative', -1, 'one'],
        ['different text (the queue was already sent)', 0, 'two'],
      ])('fails when the index is %s', (_, index, text) => {
        const [, failure] = models.taskLifecycle.unqueueMessage(queued(), index, text, LATER);

        expect(failure).toEqual(new MessageAlreadySentFailure(queued().id));
      });
    });
  });

  describe('changeRunMode', () => {
    it('changes the run mode', () => {
      expect(models.taskLifecycle.changeRunMode(newTask(), 'yolo', LATER)).toEqual({
        ...newTask(),
        runMode: 'yolo',
        updatedAt: LATER,
      });
    });
  });

  describe('nowOperating', () => {
    it('keeps the operation a working person is on, trimmed and cut short, and forgets it when the task starts again', () => {
      // Arrange
      const working = newTask({ status: 'working' });

      // Act
      const editing = models.taskLifecycle.nowOperating(working, '  Edit src/cart.ts ');
      const same = models.taskLifecycle.nowOperating(editing, 'Edit src/cart.ts');
      const unnamed = models.taskLifecycle.nowOperating(editing, undefined);
      const long = models.taskLifecycle.nowOperating(working, 'x'.repeat(90));
      const idle = models.taskLifecycle.nowOperating(newTask({ status: 'idle' }), 'Read a file');
      const [restarted] = models.taskLifecycle.markStarting({ ...editing, status: 'idle' }, LATER);

      // Assert
      expect({
        editing: editing.operation,
        same: same === editing,
        unnamed: unnamed === editing,
        long: long.operation?.length,
        idle: idle.operation,
        restarted: restarted?.operation,
      }).toEqual({
        editing: 'Edit src/cart.ts',
        same: true,
        unnamed: true,
        long: 80,
        idle: undefined,
        restarted: undefined,
      });
    });
  });

  describe('nowDoing', () => {
    it('keeps what a working person does now, and forgets it when the task starts again', () => {
      // Arrange
      const working = newTask({ status: 'working' });

      // Act
      const typing = models.taskLifecycle.nowDoing(working, 'typing');
      const [restarted] = models.taskLifecycle.markStarting({ ...typing, status: 'idle' }, LATER);

      // Assert
      expect({
        typing: typing.doing,
        same: models.taskLifecycle.nowDoing(typing, 'typing') === typing,
        nothing: models.taskLifecycle.nowDoing(typing, undefined) === typing,
        idle: models.taskLifecycle.nowDoing(newTask({ status: 'idle' }), 'reading').doing,
        restarted: restarted?.doing,
      }).toEqual({
        typing: 'typing',
        same: true,
        nothing: true,
        idle: undefined,
        restarted: undefined,
      });
    });
  });

  describe('applyTaskActivity', () => {
    it('keeps the latest plan', () => {
      const items = [{ content: 'Read', status: 'completed', priority: 'high' }] as const;

      expect(
        models.taskLifecycle.applyTaskActivity(newTask(), { type: 'plan', items }, LATER).plan,
      ).toEqual(items);
    });

    it('marks the task compacting while the office compacts its context, and drops the mark after', () => {
      // Act
      const on = models.taskLifecycle.applyTaskActivity(
        newTask(),
        { type: 'compacting', active: true },
        LATER,
      );
      const off = models.taskLifecycle.applyTaskActivity(
        on,
        { type: 'compacting', active: false },
        LATER,
      );

      // Assert
      expect({ on: on.compacting, off: 'compacting' in off }).toEqual({ on: true, off: false });
    });

    it('keeps the compactions, the latest last', () => {
      // Arrange
      const first = { at: NOW, reason: 'between-turns', before: 160_000, after: 30_000 } as const;
      const second = { at: LATER, reason: 'mid-turn', before: 210_000, failed: true } as const;

      // Act
      const once = models.taskLifecycle.applyTaskActivity(
        newTask(),
        { type: 'compaction', record: first },
        LATER,
      );
      const twice = models.taskLifecycle.applyTaskActivity(
        once,
        { type: 'compaction', record: second },
        LATER,
      );

      // Assert
      expect(twice.compactions).toEqual([first, second]);
    });

    it('forgets the compacting mark when the task closes', () => {
      // Act
      const [closed] = models.taskLifecycle.closeTask(
        newTask({ status: 'idle', compacting: true }),
        LATER,
      );
      const abandoned = models.taskLifecycle.abandonTask(
        newTask({ status: 'working', compacting: true }),
        LATER,
      );

      // Assert
      expect(['compacting' in closed!, 'compacting' in abandoned]).toEqual([false, false]);
    });

    it('keeps the usage', () => {
      const usage = { used: 10, size: 100, cost: { amount: 0.5, currency: 'USD' } };

      expect(
        models.taskLifecycle.applyTaskActivity(newTask(), { type: 'usage', usage }, LATER).usage,
      ).toEqual(usage);
    });

    it('merges control updates into the current controls', () => {
      const task = newTask({
        controls: {
          modes: [{ id: 'default', name: 'Default' }],
          models: [],
          currentModeId: 'default',
        },
      });

      const updated = models.taskLifecycle.applyTaskActivity(
        task,
        { type: 'controls', controls: { currentModeId: 'plan' } },
        LATER,
      );

      expect(updated.controls).toEqual({
        modes: [{ id: 'default', name: 'Default' }],
        models: [],
        currentModeId: 'plan',
      });
    });

    it('replaces the efforts and the current effort together, as a new model brings its own or none', () => {
      // Arrange
      const task = newTask({
        controls: {
          modes: [],
          models: [],
          efforts: [{ id: 'high', name: 'High' }],
          currentEffortId: 'high',
        },
      });

      // Act
      const updated = models.taskLifecycle.applyTaskActivity(
        task,
        { type: 'controls', controls: { currentModelId: 'lite', efforts: [] } },
        LATER,
      );

      // Assert
      expect(updated.controls).toEqual({
        modes: [],
        models: [],
        currentModelId: 'lite',
        efforts: [],
      });
    });

    it('starts controls from empty lists', () => {
      const updated = models.taskLifecycle.applyTaskActivity(
        newTask(),
        { type: 'controls', controls: { currentModelId: 'opus' } },
        LATER,
      );

      expect(updated.controls).toEqual({ modes: [], models: [], currentModelId: 'opus' });
    });

    it('renames the task from a session title and ignores blank titles', () => {
      expect(
        models.taskLifecycle.applyTaskActivity(
          newTask(),
          { type: 'title', title: 'VAT fix' },
          LATER,
        ).title,
      ).toBe('VAT fix');
      expect(
        models.taskLifecycle.applyTaskActivity(newTask(), { type: 'title', title: '  ' }, LATER),
      ).toEqual(newTask());
    });

    it('ignores transcript activities', () => {
      expect(
        models.taskLifecycle.applyTaskActivity(
          newTask(),
          { type: 'message', role: 'agent', text: 'hi' },
          LATER,
        ),
      ).toEqual(newTask());
    });
  });

  describe('touched', () => {
    it('counts each time the user stepped in, and a review round when the work had a packet or was sent back', () => {
      // Arrange
      const packet = { since: NOW, summary: 'Done.', checks: [] };

      // Act
      const once = models.taskLifecycle.touched(newTask(), false);
      const fromReview = models.taskLifecycle.touched(
        newTask({ review: packet, touches: 2, reviewRounds: 1 }),
        false,
      );
      const sentBack = models.taskLifecycle.touched(newTask(), true);

      // Assert
      expect([once, fromReview, sentBack].map((task) => [task.touches, task.reviewRounds])).toEqual(
        [
          [1, undefined],
          [3, 2],
          [1, 1],
        ],
      );
    });
  });

  describe('withCopy', () => {
    it('keeps the task’s copy', () => {
      // Arrange
      const copy = { taskId: 'task-1', source: '/work/notes', path: '/data/copies/task-1/files' };

      // Act
      const task = models.taskLifecycle.withCopy(newTask(), copy, LATER);

      // Assert
      expect(task).toMatchObject({ copy, updatedAt: LATER });
    });
  });

  describe('ownFolder', () => {
    it.each([
      [
        'its worktree',
        { worktree: { repository: '/r', path: '/r.worktrees/a', branch: 'b' } },
        '/r.worktrees/a',
      ],
      [
        'its copy',
        { copy: { taskId: 't', source: '/n', path: '/data/copies/t/files' } },
        '/data/copies/t/files',
      ],
      ['nothing in the floor’s folder', {}, undefined],
      ['nothing for no task', undefined, undefined],
    ])('is %s', (_, task, expected) => {
      // Act
      const folder = models.taskLifecycle.ownFolder(task);

      // Assert
      expect(folder).toBe(expected);
    });
  });

  describe('folderOf', () => {
    const own = { worktree: { repository: '/r', path: '/r.worktrees/a', branch: 'b' } };
    it.each([
      ['its own folder', { id: 't' }, own, undefined, '/r.worktrees/a'] as const,
      [
        'its parent’s folder for a sub-task',
        { id: 't', parentTaskId: 'p' },
        {},
        own,
        '/r.worktrees/a',
      ] as const,
      [
        'nothing for a sub-task whose parent has none',
        { id: 't', parentTaskId: 'p' },
        {},
        {},
        undefined,
      ] as const,
      ['nothing for a task with none', { id: 't' }, {}, undefined, undefined] as const,
    ])('is %s', (_, ids, task, parent, expected) => {
      // Act
      const folder = models.taskLifecycle.folderOf({ ...ids, ...task }, parent);

      // Assert
      expect(folder).toBe(expected);
    });
  });

  describe('placeOf', () => {
    it('is the floor the task belongs to and its id', () => {
      // Act
      const place = models.taskLifecycle.placeOf({ id: 'task-1', floorId: 'floor-1' });

      // Assert
      expect(place).toEqual({ floorId: 'floor-1', taskId: 'task-1' });
    });
  });
});
