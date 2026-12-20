import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Fail, type Failure, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { aTask } from '../../../../test/builders';
import { DEFAULT_SETTINGS } from '../../../domain/models/OfficeSettings';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import type { NoticeBoard } from '../../../domain/services/notice-board/NoticeBoard';
import type { OfficeQueries } from '../../../domain/services/office-queries/OfficeQueries';
import { OfficeEventHub } from './OfficeEventHub';

type SnapshotSource = () => Promise<Result<OfficeSnapshot, Failure>>;

const SNAPSHOT: OfficeSnapshot = {
  floors: [],
  staff: [],
  agentTypes: [],
  harnesses: [],
  notices: [],
  tasks: [],
  settings: DEFAULT_SETTINGS,
  terminals: [],
  browserTabs: [],
  floorChats: [],
  rules: [],
  acting: [],
  leadLog: [],
  connectors: [],
  playbooks: [],
  skills: [],
  skillSources: [],
  notebook: [],
  spec: [],
  specChanges: [],
  scripts: [],
  apps: [],
  visitors: [],
  designs: [],
};

const entry = (id: string, text: string): TranscriptEntry => ({
  kind: 'agent',
  id,
  text,
  at: '2026-12-11T10:00:00.000Z',
});

function hubWithListener(
  source: SnapshotSource = async () => Ok(SNAPSHOT),
  board = mock<NoticeBoard>({ heard: () => [] }),
) {
  const hub = new OfficeEventHub(mock<OfficeQueries>({ snapshot: source }), board);
  const received: ServerEvent[] = [];
  const unsubscribe = hub.subscribe((event) => received.push(event));
  return { hub, received, unsubscribe };
}

describe('OfficeEventHub', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  describe('#publish', () => {
    describe('happy path', () => {
      it('sends a fresh snapshot when the office changes', async () => {
        // Arrange
        const { hub, received } = hubWithListener();

        // Act
        hub.publish({ type: 'office.changed' });
        hub.publish({ type: 'office.changed' });
        await vi.advanceTimersByTimeAsync(50);

        // Assert
        expect(received).toEqual([{ type: 'snapshot', snapshot: SNAPSHOT }]);
      });

      it('sends only the latest version of each changed task', async () => {
        // Arrange
        const { hub, received } = hubWithListener();

        // Act
        hub.publish({ type: 'task.changed', task: aTask({ id: 'a', status: 'working' }) });
        hub.publish({ type: 'task.changed', task: aTask({ id: 'b' }) });
        hub.publish({ type: 'task.changed', task: aTask({ id: 'a', status: 'idle' }) });
        await vi.advanceTimersByTimeAsync(50);

        // Assert
        expect(received).toEqual([
          { type: 'tasks', tasks: [aTask({ id: 'a', status: 'idle' }), aTask({ id: 'b' })] },
        ]);
      });

      it('folds task changes into the snapshot when the office also changed', async () => {
        // Arrange
        const { hub, received } = hubWithListener();

        // Act
        hub.publish({ type: 'task.changed', task: aTask() });
        hub.publish({ type: 'office.changed' });
        await vi.advanceTimersByTimeAsync(50);

        // Assert
        expect(received).toEqual([{ type: 'snapshot', snapshot: SNAPSHOT }]);
      });

      it('merges transcript entries of a task by id', async () => {
        // Arrange
        const { hub, received } = hubWithListener();

        // Act
        hub.publish({
          type: 'transcript.changed',
          taskId: 'task-1',
          entries: [entry('e-1', 'Hel')],
        });
        hub.publish({
          type: 'transcript.changed',
          taskId: 'task-2',
          entries: [entry('e-9', 'Other')],
        });
        hub.publish({
          type: 'transcript.changed',
          taskId: 'task-1',
          entries: [entry('e-1', 'Hello'), entry('e-2', 'Done')],
        });
        await vi.advanceTimersByTimeAsync(50);

        // Assert
        expect(received).toEqual([
          {
            type: 'transcript',
            taskId: 'task-1',
            entries: [entry('e-1', 'Hello'), entry('e-2', 'Done')],
          },
          { type: 'transcript', taskId: 'task-2', entries: [entry('e-9', 'Other')] },
        ]);
      });

      it('sends a conversation written anew whole, with what was added to it after', async () => {
        // Arrange
        const { hub, received } = hubWithListener();

        // Act
        hub.publish({
          type: 'transcript.changed',
          taskId: 'task-1',
          entries: [entry('e-3', 'Later')],
        });
        hub.publish({
          type: 'transcript.changed',
          taskId: 'task-1',
          entries: [entry('e-1', 'Kept')],
          replace: true,
        });
        hub.publish({
          type: 'transcript.changed',
          taskId: 'task-1',
          entries: [entry('e-4', 'Rewound')],
        });
        await vi.advanceTimersByTimeAsync(50);
        hub.publish({
          type: 'transcript.changed',
          taskId: 'task-1',
          entries: [entry('e-5', 'Next')],
        });
        await vi.advanceTimersByTimeAsync(50);

        // Assert
        expect(received).toEqual([
          {
            type: 'transcript',
            taskId: 'task-1',
            entries: [entry('e-1', 'Kept'), entry('e-4', 'Rewound')],
            replace: true,
          },
          { type: 'transcript', taskId: 'task-1', entries: [entry('e-5', 'Next')] },
        ]);
      });

      it('sends terminal output at once, already batched', () => {
        // Arrange
        const { hub, received } = hubWithListener();

        // Act
        hub.publish({ type: 'terminal.output', tabId: 'tab-1', seq: 4, data: 'hi' });

        // Assert
        expect(received).toEqual([{ type: 'terminal', tabId: 'tab-1', seq: 4, data: 'hi' }]);
      });

      it('sends browser pictures at once, already throttled', () => {
        // Arrange
        const { hub, received } = hubWithListener();
        const frame = { data: 'anBn', width: 800, height: 600 };

        // Act
        hub.publish({ type: 'browser.frame', tabId: 'web-1', frame });

        // Assert
        expect(received).toEqual([{ type: 'browser', tabId: 'web-1', frame }]);
      });

      it('waits for the batch window before sending', async () => {
        // Arrange
        const { hub, received } = hubWithListener();

        // Act
        hub.publish({ type: 'task.changed', task: aTask() });
        await vi.advanceTimersByTimeAsync(49);

        // Assert
        expect(received).toEqual([]);
      });

      it('starts a new batch after sending one', async () => {
        // Arrange
        const { hub, received } = hubWithListener();
        hub.publish({ type: 'task.changed', task: aTask({ id: 'a' }) });
        await vi.advanceTimersByTimeAsync(50);

        // Act
        hub.publish({ type: 'task.changed', task: aTask({ id: 'b' }) });
        await vi.advanceTimersByTimeAsync(50);

        // Assert
        expect(received).toEqual([
          { type: 'tasks', tasks: [aTask({ id: 'a' })] },
          { type: 'tasks', tasks: [aTask({ id: 'b' })] },
        ]);
      });

      it('sends the notices the board keeps from an event at once, and nothing else for an announced notice', async () => {
        // Arrange
        const body = { kind: 'released' as const, name: 'Rita', agentTypeId: 'software-engineer' };
        const kept = { ...body, id: 'n-1', at: '2026-12-11T10:00:00.000Z', read: false };
        const heard = vi.fn().mockReturnValue([kept]);
        const { hub, received } = hubWithListener(undefined, mock<NoticeBoard>({ heard }));

        // Act
        hub.publish({ type: 'notice', notice: body });
        await vi.advanceTimersByTimeAsync(50);

        // Assert
        expect({ received, heard: heard.mock.calls }).toEqual({
          received: [{ type: 'notice', notice: kept }],
          heard: [[{ type: 'notice', notice: body }]],
        });
      });

      it('sends the notice a task change raises before the change itself', async () => {
        // Arrange
        const kept = {
          kind: 'released' as const,
          name: 'Rita',
          agentTypeId: 'tester',
          id: 'n-2',
          at: '2026-12-11T10:00:00.000Z',
          read: false,
        };
        const { hub, received } = hubWithListener(
          undefined,
          mock<NoticeBoard>({ heard: () => [kept] }),
        );

        // Act
        hub.publish({ type: 'task.changed', task: aTask() });
        await vi.advanceTimersByTimeAsync(50);

        // Assert
        expect(received).toEqual([
          { type: 'notice', notice: kept },
          { type: 'tasks', tasks: [aTask()] },
        ]);
      });
    });

    describe('error handling', () => {
      it('skips the snapshot when the office cannot be read', async () => {
        // Arrange
        const { hub, received } = hubWithListener(async () => Fail(new StorageFailure('disk')));

        // Act
        hub.publish({ type: 'office.changed' });
        await vi.advanceTimersByTimeAsync(50);

        // Assert
        expect(received).toEqual([]);
      });
    });
  });

  describe('#subscribe', () => {
    describe('happy path', () => {
      it('stops sending to a listener that unsubscribed', async () => {
        // Arrange
        const { hub, received, unsubscribe } = hubWithListener();
        unsubscribe();

        // Act
        hub.publish({ type: 'office.changed' });
        await vi.advanceTimersByTimeAsync(50);

        // Assert
        expect(received).toEqual([]);
      });
    });
  });

  describe('#flush', () => {
    describe('happy path', () => {
      it('sends nothing when flushed with no changes', async () => {
        // Arrange
        const { hub, received } = hubWithListener();

        // Act
        await hub.flush();

        // Assert
        expect(received).toEqual([]);
      });
    });
  });
});
