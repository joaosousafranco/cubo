import type { Result } from '@jsfsi-core/ts-crossplatform';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';

import { type AgentActivity, doingOf } from '#shared/kernel/AgentActivity';
import type { TranscriptEntry } from '#shared/kernel/Transcript';

import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import { applyTaskActivity, isOpen, nowDoing, nowOperating, type Task } from '../../models/task/Task';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { Clock, IdGenerator } from '../../ports/System';
import type { TranscriptStore } from '../../ports/TranscriptStore';
import { type NewEntry, TranscriptBook } from '../transcripts/TranscriptBook';

export type { NewEntry } from '../transcripts/TranscriptBook';

export class TaskJournal {
  private readonly tasks = new Map<string, Task>();
  private readonly book: TranscriptBook;
  private readonly writes = new Set<Promise<unknown>>();

  constructor(
    private readonly repository: Repository<Task>,
    store: TranscriptStore,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    ids: IdGenerator,
  ) {
    this.book = new TranscriptBook(store, events, clock, ids);
  }

  async load(): Promise<Result<readonly Task[], StorageFailure>> {
    const [tasks, failure] = await this.repository.list();
    if (failure) {
      return Fail(failure);
    }
    for (const task of tasks) {
      this.tasks.set(task.id, task);
    }
    return Ok(tasks);
  }

  all(): readonly Task[] {
    return [...this.tasks.values()];
  }

  get(taskId: string): Task | undefined {
    return this.tasks.get(taskId);
  }

  save(task: Task): Task {
    const previous = this.tasks.get(task.id);
    this.tasks.set(task.id, task);
    this.track(this.repository.save(task));
    this.events.publish({ type: 'task.changed', task });
    // Who has work changed, and with it when people without work leave: the office as a whole is told.
    if (task.staffId && (previous?.staffId !== task.staffId || (previous && isOpen(previous) !== isOpen(task)))) {
      this.events.publish({ type: 'office.changed' });
    }
    return task;
  }

  /** Saves a change to the task as it is now; a task no longer there is left alone. */
  change(taskId: string, change: (task: Task) => Task): void {
    const task = this.tasks.get(taskId);
    if (task) this.save(change(task));
  }

  remove(taskId: string): void {
    this.tasks.delete(taskId);
    this.book.remove(taskId);
    this.track(this.repository.remove(taskId));
  }

  transcript(taskId: string): Promise<Result<readonly TranscriptEntry[], StorageFailure>> {
    return this.book.read(taskId);
  }

  record(taskId: string, activity: AgentActivity): void {
    switch (activity.type) {
      case 'tool': {
        this.book.record(taskId, activity);
        const task = this.tasks.get(taskId);
        const doing = task && nowOperating(nowDoing(task, doingOf(activity)), activity.title);
        if (doing && doing !== task) this.save(doing);
        break;
      }
      case 'message':
      case 'notice':
        this.book.record(taskId, activity);
        break;
      case 'compaction':
      case 'compacting': {
        // A compaction that ends after its task closed belongs to a session that is gone.
        const task = this.tasks.get(taskId);
        if (!task || task.status === 'closed') break;
        if (activity.type === 'compaction') this.book.record(taskId, activity);
        this.save(applyTaskActivity(task, activity, this.clock.now()));
        break;
      }
      default: {
        const task = this.tasks.get(taskId);
        if (task) {
          this.save(applyTaskActivity(task, activity, this.clock.now()));
        }
      }
    }
  }

  /** Adds an entry to the task's conversation and gives back its id. */
  addEntry(taskId: string, entry: NewEntry): string {
    return this.book.add(taskId, entry);
  }

  /** Writes the task's conversation anew, as a rewind left it. */
  rewrite(taskId: string, entries: readonly TranscriptEntry[]): void {
    this.book.replace(taskId, entries);
  }

  async flush(): Promise<void> {
    await Promise.all([...this.writes, this.book.flush()]);
  }

  private track(write: Promise<unknown>): void {
    this.writes.add(write);
    void write.finally(() => this.writes.delete(write));
  }
}
