import { MAX_NOTICES, type Notice, type NoticeBody } from '#shared/contract/Notices';

import { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import { aTask } from '../../test/builders';
import { InMemoryNoticeStore } from '../../test/InMemoryNoticeStore';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../test/TestSystem';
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
  const outlet = new RecordingEvents();
  const store = new InMemoryNoticeStore(saved);
  const board = new NoticeBoard(outlet, store, new SequentialIds('n'), new FixedClock());
  return { outlet, store, board };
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
      const { board, outlet, store } = aBoard([aNotice('a')]);
      await board.load();

      // Act
      board.publish({ type: 'notice', notice: RELEASED });

      // Assert
      const posted = { ...RELEASED, id: 'n-1', at: TEST_NOW, read: false };
      expect({ list: board.list(), saved: store.saved, sent: outlet.notices, events: outlet.events }).toEqual({
        list: [posted, aNotice('a')],
        saved: [posted, aNotice('a')],
        sent: [posted],
        events: [{ type: 'office.changed' }],
      });
    });

    it('keeps only the newest notices', async () => {
      // Arrange
      const full = Array.from({ length: MAX_NOTICES + 5 }, (_, index) => aNotice(`old-${index}`));
      const { board } = aBoard(full);
      await board.load();

      // Act
      board.publish({ type: 'notice', notice: RELEASED });

      // Assert
      expect({ size: board.list().length, first: board.list()[0]?.id, last: board.list().at(-1)?.id }).toEqual({
        size: MAX_NOTICES,
        first: 'n-1',
        last: `old-${MAX_NOTICES - 2}`,
      });
    });

    it('passes every other event on', () => {
      // Arrange
      const { board, outlet } = aBoard();

      // Act
      board.publish({ type: 'office.changed' });
      board.publish({ type: 'transcript.changed', taskId: 'task-1', entries: [] });

      // Assert
      expect(outlet.events).toEqual([
        { type: 'office.changed' },
        { type: 'transcript.changed', taskId: 'task-1', entries: [] },
      ]);
    });

    it('tells once when a task asks for permission, and again for its next question', () => {
      // Arrange
      const { board, outlet } = aBoard();
      const waiting = aTask({ status: 'waiting', pendingPermission: PERMISSION });

      // Act
      board.publish({ type: 'task.changed', task: aTask({ status: 'working' }) });
      board.publish({ type: 'task.changed', task: waiting });
      board.publish({ type: 'task.changed', task: waiting });
      board.publish({ type: 'task.changed', task: aTask({ status: 'working' }) });
      board.publish({
        type: 'task.changed',
        task: aTask({ status: 'waiting', staffId: undefined, pendingPermission: { ...PERMISSION, id: 'p-2' } }),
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
          id: 'n-2',
          at: TEST_NOW,
          read: false,
        },
      ]);
      expect(outlet.ofType('task.changed')).toHaveLength(5);
    });

    it('tells once when a turn ends asking the user, with its first question', () => {
      // Arrange
      const { board, outlet } = aBoard();
      const asks = aTask({
        status: 'idle',
        needsReply: [
          { text: 'Update the docs too?', options: [] },
          { text: 'Which database?', options: ['Postgres'] },
        ],
      });

      // Act
      board.publish({ type: 'task.changed', task: asks });
      board.publish({ type: 'task.changed', task: asks });
      board.publish({ type: 'task.changed', task: aTask({ status: 'working' }) });
      board.publish({ type: 'task.changed', task: asks });

      // Assert
      expect(outlet.notices.map((notice) => notice.kind === 'needsYou' && notice.question)).toEqual([
        'Update the docs too?',
        'Update the docs too?',
      ]);
    });

    it('tells only the text of a question that has a recommended answer', () => {
      // Arrange
      const { board, outlet } = aBoard();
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
      board.publish({ type: 'task.changed', task: asks });

      // Assert
      expect(outlet.notices.map((notice) => notice.kind === 'needsYou' && notice.question)).toEqual([
        'What would you like done?',
      ]);
    });

    it('tells once when a task fails', () => {
      // Arrange
      const { board, outlet } = aBoard();
      const failed = aTask({ status: 'failed', failure: { reason: 'turn', message: 'The agent stopped.' } });

      // Act
      board.publish({ type: 'task.changed', task: failed });
      board.publish({ type: 'task.changed', task: failed });
      board.publish({ type: 'task.changed', task: aTask({ status: 'failed' }) });

      // Assert
      expect(outlet.notices).toEqual([
        expect.objectContaining({ kind: 'taskFailed', taskId: 'task-1', message: 'The agent stopped.' }),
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
  });

  describe('error handling', () => {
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
