import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { InMemoryTranscriptStore } from '../../../../test/InMemoryTranscriptStore';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import type { Repository } from '../../ports/Repository';
import type { TranscriptStore } from '../../ports/TranscriptStore';
import { TaskJournal } from './TaskJournal';

const models = new TestModels();

function setup(tasks: Task[] = []) {
  const repository = new InMemoryRepository<Task>(tasks);
  const store = new InMemoryTranscriptStore();
  const events = new RecordingEvents();
  const journal = new TaskJournal(
    repository,
    store,
    events,
    new FixedClock(),
    new SequentialIds(),
    models.taskLifecycle,
    models.agentActivities,
    models.transcript,
  );
  return { repository, store, events, journal };
}

describe('TaskJournal', () => {
  afterEach(() => vi.clearAllMocks());

  describe('happy path', () => {
    it('loads every task from the repository', async () => {
      const { journal } = setup([aTask({ id: 't1' }), aTask({ id: 't2' })]);

      const [tasks] = await journal.load();

      expect(tasks!.map((t) => t.id)).toEqual(['t1', 't2']);
      expect(journal.all().map((t) => t.id)).toEqual(['t1', 't2']);
      expect(journal.get('t1')).toEqual(aTask({ id: 't1' }));
    });

    it('finds the parent of a sub-task, and none for a task that is not one', async () => {
      // Arrange
      const { journal } = setup([aTask({ id: 'p' }), aTask({ id: 's', parentTaskId: 'p' })]);
      await journal.load();

      // Act
      const parents = [
        journal.parentOf(journal.get('s')!)?.id,
        journal.parentOf(journal.get('p')!),
        journal.parentOf({ parentTaskId: 'gone' }),
      ];

      // Assert
      expect(parents).toEqual(['p', undefined, undefined]);
    });

    it('tells a listener once, when an open task is saved closed', async () => {
      // Arrange
      const { journal } = setup([
        aTask({ id: 't1', status: 'working' }),
        aTask({ id: 'was', status: 'closed' }),
      ]);
      await journal.load();
      const closed: string[] = [];
      journal.onClosed((task) => closed.push(task.id));

      // Act
      journal.save(aTask({ id: 't1', status: 'idle' }));
      journal.save(aTask({ id: 't1', status: 'closed' }));
      journal.save(aTask({ id: 't1', status: 'closed' }));
      journal.save(aTask({ id: 'was', status: 'closed' }));
      journal.save(aTask({ id: 'new', status: 'closed' }));

      // Assert
      expect(closed).toEqual(['t1']);
    });

    it('changes a task as it is now, and leaves alone one that is not there', async () => {
      // Arrange
      const { journal } = setup([aTask({ id: 't1', title: 'Old' })]);
      await journal.load();

      // Act
      journal.change('t1', (task) => ({ ...task, title: 'New' }));
      journal.change('missing', (task) => ({ ...task, title: 'Never' }));

      // Assert
      expect(journal.all().map((task) => task.title)).toEqual(['New']);
    });

    it('saves a task, persists it and publishes the change', async () => {
      const { journal, repository, events } = setup();

      journal.save(aTask({ id: 't1', title: 'New' }));
      await journal.flush();

      expect(repository.find('t1')!.title).toBe('New');
      expect(events.events).toEqual([
        { type: 'task.changed', task: aTask({ id: 't1', title: 'New' }) },
        { type: 'office.changed' },
      ]);
    });

    it('tells the whole office when a task opens, closes or changes person, since who has work changed', async () => {
      // Arrange
      const { journal, events } = setup([aTask({ id: 't1' })]);
      await journal.load();

      // Act
      journal.save(aTask({ id: 't1', title: 'Renamed' }));
      const renamed = events.ofType('office.changed').length;
      journal.save(aTask({ id: 't1', status: 'closed' }));
      journal.save(aTask({ id: 't1', staffId: 'staff-2', status: 'closed' }));
      journal.save(aTask({ id: 't2', staffId: undefined, status: 'queued' }));

      // Assert
      expect({ renamed, total: events.ofType('office.changed').length }).toEqual({
        renamed: 0,
        total: 2,
      });
    });

    it('records streamed messages into the transcript and publishes only what changed', async () => {
      const { journal, store, events } = setup([aTask({ id: 't1' })]);
      await journal.load();

      journal.record('t1', { type: 'message', role: 'agent', text: 'Hel' });
      journal.record('t1', { type: 'message', role: 'agent', text: 'lo' });
      await journal.flush();

      const entry = { kind: 'agent', id: 'entry-1', text: 'Hello', at: TEST_NOW };
      expect(store.transcripts.get('t1')).toEqual([entry]);
      expect(events.ofType('transcript.changed').at(-1)).toEqual({
        type: 'transcript.changed',
        taskId: 't1',
        entries: [entry],
      });
    });

    it('records tool calls and notices', async () => {
      const { journal } = setup([aTask({ id: 't1' })]);
      await journal.load();

      journal.record('t1', { type: 'tool', toolCallId: 'tool-1', title: 'Read', kind: 'read' });
      journal.record('t1', { type: 'notice', severity: 'warning', text: 'Slow' });

      const [entries] = await journal.transcript('t1');
      expect(entries).toEqual([
        {
          kind: 'tool',
          id: 'tool-1',
          title: 'Read',
          toolKind: 'read',
          status: 'pending',
          diffs: [],
          locations: [],
          at: TEST_NOW,
        },
        { kind: 'notice', id: 'entry-1', severity: 'warning', text: 'Slow', at: TEST_NOW },
      ]);
    });

    it('keeps what a working person does now and the operation they are on, as their tool calls show, saving only a change', async () => {
      // Arrange
      const { journal, events } = setup([aTask({ id: 't1', status: 'working' })]);
      await journal.load();

      // Act
      journal.record('t1', { type: 'tool', toolCallId: 'a', title: 'Edit app.ts', kind: 'edit' });
      journal.record('t1', { type: 'tool', toolCallId: 'b', title: 'Edit view.ts', kind: 'edit' });
      journal.record('t1', { type: 'tool', toolCallId: 'b', status: 'completed' });
      journal.record('gone', { type: 'tool', toolCallId: 'c', kind: 'read' });

      // Assert
      expect({
        doing: journal.get('t1')?.doing,
        operation: journal.get('t1')?.operation,
        saves: events.ofType('task.changed').length,
      }).toEqual({ doing: 'typing', operation: 'Edit view.ts', saves: 2 });
    });

    it('applies task activities to the task', () => {
      const { journal, events } = setup([aTask({ id: 't1' })]);
      journal.save(aTask({ id: 't1' }));

      journal.record('t1', { type: 'usage', usage: { used: 5, size: 10 } });

      expect(journal.get('t1')!.usage).toEqual({ used: 5, size: 10 });
      expect(events.ofType('task.changed')).toHaveLength(2);
    });

    it('keeps a compaction on the task and in its transcript as the office’s, and the compacting mark while it runs', async () => {
      // Arrange
      const { journal } = setup([aTask({ id: 't1', status: 'working' })]);
      await journal.load();
      const record = {
        at: TEST_NOW,
        reason: 'between-turns',
        before: 160_000,
        after: 30_000,
      } as const;

      // Act
      journal.record('t1', { type: 'compacting', active: true });
      const compacting = journal.get('t1')?.compacting;
      journal.record('t1', { type: 'compaction', record });
      journal.record('t1', { type: 'compacting', active: false });

      // Assert
      const [entries] = await journal.transcript('t1');
      expect({ compacting, task: journal.get('t1'), entries }).toEqual({
        compacting: true,
        task: expect.not.objectContaining({ compacting: expect.anything() }),
        entries: [
          {
            kind: 'compaction',
            id: 'entry-1',
            reason: 'between-turns',
            before: 160_000,
            after: 30_000,
            at: TEST_NOW,
          },
        ],
      });
      expect(journal.get('t1')?.compactions).toEqual([record]);
    });

    it('writes nothing for a compaction that ends after its task closed', async () => {
      // Arrange
      const { journal } = setup([aTask({ id: 't1', status: 'closed' })]);
      await journal.load();

      // Act
      journal.record('t1', {
        type: 'compaction',
        record: { at: TEST_NOW, reason: 'mid-turn', before: 210_000 },
      });
      journal.record('t1', { type: 'compacting', active: true });

      // Assert
      const [entries] = await journal.transcript('t1');
      expect({ entries, task: journal.get('t1') }).toEqual({
        entries: [],
        task: aTask({ id: 't1', status: 'closed' }),
      });
    });

    it('ignores task activities for unknown tasks', () => {
      const { journal, events } = setup();

      journal.record('ghost', { type: 'plan', items: [] });

      expect(events.events).toEqual([]);
    });

    it('loads a transcript from the store once and caches it', async () => {
      const store = mock<TranscriptStore>({
        load: vi.fn().mockResolvedValue(Ok([{ kind: 'user', id: 'u', text: 'hi', at: TEST_NOW }])),
      });
      const journal = new TaskJournal(
        new InMemoryRepository<Task>([aTask({ id: 't1', floorId: 'floor-2' })]),
        store,
        new RecordingEvents(),
        new FixedClock(),
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );

      await journal.load();
      await journal.transcript('t1');
      const [entries] = await journal.transcript('t1');

      expect(entries).toEqual([{ kind: 'user', id: 'u', text: 'hi', at: TEST_NOW }]);
      expect(store.load).toHaveBeenCalledTimes(1);
      expect(store.load).toHaveBeenCalledWith('floor-2', 't1');
    });

    it("keeps a task's transcript under the task's floor", async () => {
      // Arrange
      const { journal, store } = setup([aTask({ id: 't1', floorId: 'floor-2' })]);
      await journal.load();

      // Act
      journal.addEntry('t1', { kind: 'user', text: 'hi' });
      journal.record('t1', { type: 'notice', severity: 'info', text: 'Ok' });
      journal.rewrite('t1', []);
      await journal.flush();

      // Assert
      expect(store.floors.get('t1')).toBe('floor-2');
    });

    it('has no conversation for a task that is not there, and writes none', async () => {
      // Arrange
      const { journal, store } = setup();

      // Act
      const id = journal.addEntry('gone', { kind: 'user', text: 'hi' });
      journal.record('gone', { type: 'message', role: 'agent', text: 'late' });
      journal.record('gone', { type: 'notice', severity: 'info', text: 'late' });
      journal.rewrite('gone', []);
      journal.remove('gone');
      const [entries] = await journal.transcript('gone');
      await journal.flush();

      // Assert
      expect({ id, entries, saved: store.transcripts.size }).toEqual({
        id: undefined,
        entries: [],
        saved: 0,
      });
    });

    it('removes a task and its transcript', async () => {
      const { journal, repository, store } = setup([aTask({ id: 't1' })]);
      await journal.load();
      journal.addEntry('t1', { kind: 'user', text: 'hi' });

      journal.remove('t1');
      await journal.flush();

      expect(journal.get('t1')).toBeUndefined();
      expect(repository.find('t1')).toBeUndefined();
      expect(store.transcripts.has('t1')).toBe(false);
    });
  });

  describe('error handling', () => {
    it('returns the storage failure when tasks cannot be loaded', async () => {
      const repository = mock<Repository<Task>>({
        list: vi.fn().mockResolvedValue(Fail(new StorageFailure('disk'))),
      });
      const journal = new TaskJournal(
        repository,
        new InMemoryTranscriptStore(),
        new RecordingEvents(),
        new FixedClock(),
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );

      const [, failure] = await journal.load();

      expect(failure).toEqual(new StorageFailure('disk'));
    });

    it('returns the storage failure when a transcript cannot be loaded', async () => {
      const store = mock<TranscriptStore>({
        load: vi.fn().mockResolvedValue(Fail(new StorageFailure('disk'))),
      });
      const journal = new TaskJournal(
        new InMemoryRepository<Task>([aTask({ id: 't1', floorId: 'floor-2' })]),
        store,
        new RecordingEvents(),
        new FixedClock(),
        new SequentialIds(),
        models.taskLifecycle,
        models.agentActivities,
        models.transcript,
      );

      await journal.load();
      const [, failure] = await journal.transcript('t1');

      expect(failure).toEqual(new StorageFailure('disk'));
    });
  });
});
