import { MAX_NOTICES, type Notice, type NoticeBody } from '@cubo/contract/contract/Notices';
import { aTask } from '../../../../test/builders';
import { InMemoryNoticeStore } from '../../../../test/InMemoryNoticeStore';
import { TestNoticeBoard } from '../../../../test/TestNoticeBoard';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { StorageFailure } from '../../models/StorageFailure';
import { NoticeBoard } from './NoticeBoard';

const RELEASED: NoticeBody = { kind: 'released', name: 'Rita', agentTypeId: 'software-engineer' };
const PERMISSION = {
  id: 'p-1',
  title: 'Run npm test?',
  options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' as const }],
  requestedAt: TEST_NOW,
};

function aNotice(id: string, read = false): Notice {
  return { ...RELEASED, id, at: TEST_NOW, read };
}

function aBoard(saved: readonly Notice[] = []) {
  return aBoardOn(new FixedClock(), saved);
}

function aBoardOn(clock: FixedClock, saved: readonly Notice[] = []) {
  const outlet = new RecordingEvents();
  const store = new InMemoryNoticeStore(saved);
  const board = new TestNoticeBoard(outlet, new SequentialIds(), clock, store);
  return { outlet, store, board, hub: board };
}

describe('NoticeBoard', () => {
  describe('happy path', () => {
    it('loads the notices an earlier run kept', async () => {
      // Arrange
      const { board } = aBoard([aNotice('a'), aNotice('b', true)]);

      // Act
      const [, failure] = await board.load();

      // Assert
      expect({ failure, list: board.list() }).toEqual({
        failure: undefined,
        list: [aNotice('a'), aNotice('b', true)],
      });
    });

    it('keeps a posted notice first, saves it, and sends it out at once', async () => {
      // Arrange
      const { board, hub, outlet, store } = aBoard([aNotice('a')]);
      await board.load();

      // Act
      hub.publish({ type: 'notice', notice: RELEASED });

      // Assert
      const posted = { ...RELEASED, id: 'notice-1', at: TEST_NOW, read: false };
      expect({
        list: board.list(),
        saved: store.saved,
        sent: outlet.notices,
        events: outlet.events,
      }).toEqual({
        list: [posted, aNotice('a')],
        saved: [posted, aNotice('a')],
        sent: [posted],
        events: [{ type: 'office.changed' }],
      });
    });

    it('keeps only the newest notices', async () => {
      // Arrange
      const full = Array.from({ length: MAX_NOTICES + 5 }, (_, index) => aNotice(`old-${index}`));
      const { board, hub } = aBoard(full);
      await board.load();

      // Act
      hub.publish({ type: 'notice', notice: RELEASED });

      // Assert
      expect({
        size: board.list().length,
        first: board.list()[0]?.id,
        last: board.list().at(-1)?.id,
      }).toEqual({
        size: MAX_NOTICES,
        first: 'notice-1',
        last: `old-${MAX_NOTICES - 2}`,
      });
    });

    it('gives back the notices an event raises, kept, and none for other events', () => {
      // Arrange
      const outlet = new RecordingEvents();
      const board = new NoticeBoard(
        outlet,
        new InMemoryNoticeStore(),
        new SequentialIds(),
        new FixedClock(),
      );

      // Act
      const announced = board.heard({ type: 'notice', notice: RELEASED });
      const other = board.heard({ type: 'office.changed' });

      // Assert
      expect({ announced, other }).toEqual({
        announced: [{ ...RELEASED, id: 'notice-1', at: TEST_NOW, read: false }],
        other: [],
      });
    });

    it('passes every other event on', () => {
      // Arrange
      const { hub, outlet } = aBoard();

      // Act
      hub.publish({ type: 'office.changed' });
      hub.publish({ type: 'transcript.changed', taskId: 'task-1', entries: [] });

      // Assert
      expect(outlet.events).toEqual([
        { type: 'office.changed' },
        { type: 'transcript.changed', taskId: 'task-1', entries: [] },
      ]);
    });

    it('tells once when a task asks for permission, and again for its next question', () => {
      // Arrange
      const { hub, outlet } = aBoard();
      const waiting = aTask({ status: 'waiting', pendingPermission: PERMISSION });

      // Act
      hub.publish({ type: 'task.changed', task: aTask({ status: 'working' }) });
      hub.publish({ type: 'task.changed', task: waiting });
      hub.publish({ type: 'task.changed', task: waiting });
      hub.publish({ type: 'task.changed', task: aTask({ status: 'working' }) });
      hub.publish({
        type: 'task.changed',
        task: aTask({
          status: 'waiting',
          staffId: undefined,
          pendingPermission: { ...PERMISSION, id: 'p-2' },
        }),
      });

      // Assert
      expect(outlet.notices).toEqual([
        expect.objectContaining({
          kind: 'needsYou',
          taskId: 'task-1',
          title: 'Fix the bug',
          staffId: 'staff-1',
          question: 'Run npm test?',
        }),
        {
          kind: 'needsYou',
          taskId: 'task-1',
          title: 'Fix the bug',
          question: 'Run npm test?',
          id: 'notice-2',
          at: TEST_NOW,
          read: false,
        },
      ]);
      expect(outlet.ofType('task.changed')).toHaveLength(5);
    });

    it('tells how much of a cut question was left off', () => {
      // Arrange
      const { hub, outlet } = aBoard();
      const waiting = aTask({
        status: 'waiting',
        pendingPermission: { ...PERMISSION, titleCut: 7 },
      });

      // Act
      hub.publish({ type: 'task.changed', task: waiting });

      // Assert
      expect(outlet.notices).toEqual([expect.objectContaining({ questionCut: 7 })]);
    });

    it('tells once when a turn ends asking the user, with its first question', () => {
      // Arrange
      const { hub, outlet } = aBoard();
      const asks = aTask({
        status: 'idle',
        needsReply: [
          { text: 'Update the docs too?', options: [] },
          { text: 'Which database?', options: ['Postgres'] },
        ],
      });

      // Act
      hub.publish({ type: 'task.changed', task: asks });
      hub.publish({ type: 'task.changed', task: asks });
      hub.publish({ type: 'task.changed', task: aTask({ status: 'working' }) });
      hub.publish({ type: 'task.changed', task: asks });

      // Assert
      expect(outlet.notices.map((notice) => notice.kind === 'needsYou' && notice.question)).toEqual(
        ['Update the docs too?', 'Update the docs too?'],
      );
    });

    it('tells only the text of a question that has a recommended answer', () => {
      // Arrange
      const { hub, outlet } = aBoard();
      const asks = aTask({
        status: 'idle',
        needsReply: [
          {
            text: 'What would you like done?',
            options: ['Build or fix something', 'Clarify an idea'],
            recommended: 'Build or fix something',
          },
        ],
      });

      // Act
      hub.publish({ type: 'task.changed', task: asks });

      // Assert
      expect(outlet.notices.map((notice) => notice.kind === 'needsYou' && notice.question)).toEqual(
        ['What would you like done?'],
      );
    });

    it('tells once when a task fails', () => {
      // Arrange
      const { hub, outlet } = aBoard();
      const failed = aTask({
        status: 'failed',
        failure: { reason: 'turn', message: 'The agent stopped.' },
      });

      // Act
      hub.publish({ type: 'task.changed', task: failed });
      hub.publish({ type: 'task.changed', task: failed });
      hub.publish({ type: 'task.changed', task: aTask({ status: 'failed' }) });

      // Assert
      expect(outlet.notices).toEqual([
        expect.objectContaining({
          kind: 'taskFailed',
          taskId: 'task-1',
          message: 'The agent stopped.',
        }),
      ]);
    });

    it('keeps one unread went-ahead notice per task, counting each report and moving it to the top', () => {
      // Arrange
      const { board, hub, outlet } = aBoard();
      const told = (taskId: string, action: string): NoticeBody => ({
        kind: 'told',
        taskId,
        title: `Task ${taskId}`,
        action,
        actionKind: 'commit',
      });

      // Act
      hub.publish({ type: 'notice', notice: told('t1', 'git commit') });
      hub.publish({ type: 'notice', notice: told('t2', 'npm publish') });
      hub.publish({ type: 'notice', notice: told('t1', 'git tag') });
      hub.publish({ type: 'notice', notice: RELEASED });
      hub.publish({ type: 'notice', notice: told('t1', 'git push') });

      // Assert
      expect({
        list: board
          .list()
          .map((notice) => [
            notice.id,
            notice.kind,
            notice.kind === 'told' ? [notice.taskId, notice.action, notice.count] : undefined,
          ]),
        sent: outlet.notices.at(-1),
      }).toEqual({
        list: [
          ['notice-1', 'told', ['t1', 'git push', 3]],
          ['notice-3', 'released', undefined],
          ['notice-2', 'told', ['t2', 'npm publish', undefined]],
        ],
        sent: { ...told('t1', 'git push'), count: 3, id: 'notice-1', at: TEST_NOW, read: false },
      });
    });

    it('starts a new went-ahead notice once the task’s last one is read', () => {
      // Arrange
      const { board, hub } = aBoard();
      const told: NoticeBody = {
        kind: 'told',
        taskId: 't1',
        title: 'Ship',
        action: 'git push',
        actionKind: 'commit',
      };
      hub.publish({ type: 'notice', notice: told });
      hub.publish({ type: 'notice', notice: told });
      board.markAllRead();

      // Act
      hub.publish({ type: 'notice', notice: told });

      // Assert
      expect(
        board.list().map((notice) => [notice.id, notice.read, 'count' in notice && notice.count]),
      ).toEqual([
        ['notice-2', false, false],
        ['notice-1', true, 2],
      ]);
    });

    it('folds people leaving close together into one unread notice, naming each, and moves it to the top', () => {
      // Arrange
      const clock = new FixedClock('2026-12-11T10:00:00.000Z');
      const { board, hub, outlet } = aBoardOn(clock);
      hub.publish({ type: 'notice', notice: { kind: 'left', names: ['Ana'] } });
      hub.publish({ type: 'notice', notice: RELEASED });

      // Act
      clock.set('2026-12-11T10:00:40.000Z');
      hub.publish({ type: 'notice', notice: { kind: 'left', names: ['Rui', 'Eva'] } });

      // Assert
      const folded = {
        kind: 'left',
        names: ['Ana', 'Rui', 'Eva'],
        id: 'notice-1',
        at: '2026-12-11T10:00:40.000Z',
        read: false,
      };
      expect({
        list: board.list().map((notice) => [notice.id, notice.kind]),
        sent: outlet.notices.at(-1),
      }).toEqual({
        list: [
          ['notice-1', 'left'],
          ['notice-2', 'released'],
        ],
        sent: folded,
      });
    });

    it.each([
      ['a minute or more after the last', '2026-12-11T10:01:00.000Z', false],
      ['after the last was read', '2026-12-11T10:00:10.000Z', true],
    ])('starts a new leaving notice %s', (_, later, readFirst) => {
      // Arrange
      const clock = new FixedClock('2026-12-11T10:00:00.000Z');
      const { board, hub } = aBoardOn(clock);
      hub.publish({ type: 'notice', notice: { kind: 'left', names: ['Ana'] } });
      if (readFirst) board.markAllRead();

      // Act
      clock.set(later);
      hub.publish({ type: 'notice', notice: { kind: 'left', names: ['Rui'] } });

      // Assert
      expect(
        board.list().map((notice) => [notice.id, notice.kind === 'left' ? notice.names : []]),
      ).toEqual([
        ['notice-2', ['Rui']],
        ['notice-1', ['Ana']],
      ]);
    });

    it('counts the minute a leaving notice folds people in from its first post, not its latest', () => {
      // Arrange
      const clock = new FixedClock('2026-12-11T10:00:00.000Z');
      const { board, hub } = aBoardOn(clock);
      hub.publish({ type: 'notice', notice: { kind: 'left', names: ['Ana'] } });
      clock.set('2026-12-11T10:00:50.000Z');
      hub.publish({ type: 'notice', notice: { kind: 'left', names: ['Rui'] } });

      // Act
      clock.set('2026-12-11T10:01:10.000Z');
      hub.publish({ type: 'notice', notice: { kind: 'left', names: ['Eva'] } });

      // Assert
      expect(
        board.list().map((notice) => [notice.id, notice.kind === 'left' ? notice.names : []]),
      ).toEqual([
        ['notice-2', ['Eva']],
        ['notice-1', ['Ana', 'Rui']],
      ]);
    });

    it('counts the minute of a leaving notice an earlier run kept from when it was last posted', async () => {
      // Arrange
      const clock = new FixedClock('2026-12-11T10:00:30.000Z');
      const kept: Notice = {
        kind: 'left',
        names: ['Ana'],
        id: 'kept',
        at: '2026-12-11T10:00:00.000Z',
        read: false,
      };
      const { board, hub } = aBoardOn(clock, [kept]);
      await board.load();

      // Act
      hub.publish({ type: 'notice', notice: { kind: 'left', names: ['Rui'] } });

      // Assert
      expect(
        board.list().map((notice) => [notice.id, notice.kind === 'left' ? notice.names : []]),
      ).toEqual([['kept', ['Ana', 'Rui']]]);
    });

    it('folds at most 50 names into a leaving notice, then starts a new one', () => {
      // Arrange
      const clock = new FixedClock('2026-12-11T10:00:00.000Z');
      const { board, hub } = aBoardOn(clock);
      const many = Array.from({ length: 49 }, (_, n) => `Person ${n + 1}`);
      hub.publish({ type: 'notice', notice: { kind: 'left', names: many } });
      hub.publish({ type: 'notice', notice: { kind: 'left', names: ['Ana'] } });

      // Act
      hub.publish({ type: 'notice', notice: { kind: 'left', names: ['Rui'] } });

      // Assert
      expect(
        board.list().map((notice) => [notice.id, notice.kind === 'left' ? notice.names.length : 0]),
      ).toEqual([
        ['notice-2', 1],
        ['notice-1', 50],
      ]);
    });

    it('marks notices read, all of them, and clears the read ones', async () => {
      // Arrange
      const { board, store } = aBoard([aNotice('a'), aNotice('b'), aNotice('c')]);
      await board.load();

      // Act
      board.markRead(['b']);
      const one = board.list();
      board.clearRead();
      const cleared = board.list();
      board.markAllRead();

      // Assert
      expect({ one, cleared, all: board.list(), saved: store.saved }).toEqual({
        one: [aNotice('a'), aNotice('b', true), aNotice('c')],
        cleared: [aNotice('a'), aNotice('c')],
        all: [aNotice('a', true), aNotice('c', true)],
        saved: [aNotice('a', true), aNotice('c', true)],
      });
    });

    it('drops the notices of tasks that are gone, saves and tells the windows', async () => {
      // Arrange
      const about = (id: string, taskId: string): Notice => ({
        kind: 'taskFailed',
        taskId,
        title: 'Fix it',
        message: 'Broke.',
        id,
        at: TEST_NOW,
        read: false,
      });
      const { board, store, outlet } = aBoard([
        about('a', 'task-1'),
        aNotice('b'),
        about('c', 'task-2'),
        about('d', 'task-3'),
      ]);
      await board.load();

      // Act
      await board.dropTasks(['task-1', 'task-3']);

      // Assert
      expect({ list: board.list(), saved: store.saved, events: outlet.events }).toEqual({
        list: [aNotice('b'), about('c', 'task-2')],
        saved: [aNotice('b'), about('c', 'task-2')],
        events: [{ type: 'office.changed' }],
      });
    });

    it('tells again of a task seen before its notices were dropped', async () => {
      // Arrange
      const { board, hub } = aBoard();
      const failed = aTask({
        status: 'failed',
        failure: { reason: 'turn', message: 'Broke.' },
      });
      hub.publish({ type: 'task.changed', task: failed });

      // Act
      await board.dropTasks([failed.id]);
      hub.publish({ type: 'task.changed', task: failed });

      // Assert
      expect(board.list().map((notice) => notice.kind)).toEqual(['taskFailed']);
    });
  });

  describe('error handling', () => {
    it('reports notices it cannot save when dropping the tasks’, and still tells the windows', async () => {
      // Arrange
      const { board, store, outlet } = aBoard([aNotice('a')]);
      await board.load();
      store.savingFails = true;

      // Act
      const [, failure] = await board.dropTasks(['task-1']);

      // Assert
      expect({ failure, events: outlet.events }).toEqual({
        failure: new StorageFailure(new Error('disk')),
        events: [{ type: 'office.changed' }],
      });
    });

    it('reports notices it cannot load and starts empty', async () => {
      // Arrange
      const { board, store } = aBoard([aNotice('a')]);
      store.failing = true;

      // Act
      const [, failure] = await board.load();

      // Assert
      expect({ failure, list: board.list() }).toEqual({
        failure: new StorageFailure(new Error('disk')),
        list: [],
      });
    });
  });
});
