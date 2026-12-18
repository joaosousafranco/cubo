// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentActivities } from '@cubo/contract/kernel/AgentActivities';
import type { AgentActivity } from '@cubo/contract/kernel/AgentActivity';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Transcript, type TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import type { Result } from '@jsfsi-core/ts-crossplatform';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TasksRepository } from '../../../repositories/tasks-repository/TasksRepository';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskTranscriptStore } from '../../ports/TaskTranscriptStore';
import { type NewEntry, TranscriptBook } from '../transcript-book/TranscriptBook';

export type { NewEntry } from '../transcript-book/TranscriptBook';

/** The office's tasks as they are now, kept in memory and saved after each change, with each task's conversation. */
@Injectable()
export class TaskJournal {
  private readonly tasks = new Map<string, Task>();
  private readonly book: TranscriptBook;
  private readonly writes = new Set<Promise<unknown>>();

  constructor(
    private readonly repository: TasksRepository,
    store: TaskTranscriptStore,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    ids: IdGenerator,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly agentActivities: AgentActivities,
    transcript: Transcript,
  ) {
    this.book = new TranscriptBook(store, events, clock, ids, transcript);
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
    if (
      task.staffId &&
      (previous?.staffId !== task.staffId ||
        (previous && this.taskLifecycle.isOpen(previous) !== this.taskLifecycle.isOpen(task)))
    ) {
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
        const doing =
          task &&
          this.taskLifecycle.nowOperating(
            this.taskLifecycle.nowDoing(task, this.agentActivities.doingOf(activity)),
            activity.title,
          );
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
        this.save(this.taskLifecycle.applyTaskActivity(task, activity, this.clock.now()));
        break;
      }
      default: {
        const task = this.tasks.get(taskId);
        if (task) {
          this.save(this.taskLifecycle.applyTaskActivity(task, activity, this.clock.now()));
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
