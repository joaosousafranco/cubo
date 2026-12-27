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
import type { UsageSubject } from '../../models/UsageEntry';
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
  private readonly closedListeners: ((task: Task) => void)[] = [];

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

  /** The task a sub-task belongs to; none for a task that is not a sub-task, or whose parent is gone. */
  parentOf(task: Pick<Task, 'parentTaskId'>): Task | undefined {
    return task.parentTaskId ? this.tasks.get(task.parentTaskId) : undefined;
  }

  /**
   * What a task's tokens count against on the Usage page: an automation that loops, an app whose lead was asked, or a
   * plain task. A sub-task counts with the work it is part of, so it follows the task at the root of its chain.
   */
  usageSubjectOf(task: Task): UsageSubject {
    let root = task;
    for (let parent = this.parentOf(root); parent; parent = this.parentOf(root)) root = parent;
    return {
      kind: root.repeat ? 'automation' : root.startedByApp ? 'app' : 'task',
      id: task.id,
      title: task.title,
      agentTypeId: task.agentTypeId,
      ...(task.staffId ? { staffId: task.staffId } : {}),
    };
  }

  /** Calls `listener` each time a task that was open is saved closed. */
  onClosed(listener: (task: Task) => void): void {
    this.closedListeners.push(listener);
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
    if (task.status === 'closed' && previous && previous.status !== 'closed') {
      for (const listener of this.closedListeners) listener(task);
    }
    return task;
  }

  /** Saves a change to the task as it is now; a task no longer there is left alone. */
  change(taskId: string, change: (task: Task) => Task): void {
    const task = this.tasks.get(taskId);
    if (task) this.save(change(task));
  }

  remove(taskId: string): void {
    const floorId = this.tasks.get(taskId)?.floorId;
    this.tasks.delete(taskId);
    if (floorId) this.book.remove(floorId, taskId);
    this.track(this.repository.remove(taskId));
  }

  transcript(taskId: string): Promise<Result<readonly TranscriptEntry[], StorageFailure>> {
    const floorId = this.floorOf(taskId);
    return floorId ? this.book.read(floorId, taskId) : Promise.resolve(Ok([]));
  }

  record(taskId: string, activity: AgentActivity): void {
    const floorId = this.floorOf(taskId);
    switch (activity.type) {
      case 'tool': {
        if (floorId) this.book.record(floorId, taskId, activity);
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
        if (floorId) this.book.record(floorId, taskId, activity);
        break;
      case 'compaction':
      case 'compacting': {
        // A compaction that ends after its task closed belongs to a session that is gone.
        const task = this.tasks.get(taskId);
        if (!task || task.status === 'closed') break;
        if (activity.type === 'compaction') this.book.record(task.floorId, taskId, activity);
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

  /**
   * Adds an entry to the task's conversation and gives back its id; a task that is gone has no conversation to add to,
   * and gets none.
   */
  addEntry(taskId: string, entry: NewEntry): string | undefined {
    const floorId = this.floorOf(taskId);
    return floorId ? this.book.add(floorId, taskId, entry) : undefined;
  }

  /** Writes the task's conversation anew, as a rewind left it. */
  rewrite(taskId: string, entries: readonly TranscriptEntry[]): void {
    const floorId = this.floorOf(taskId);
    if (floorId) this.book.replace(floorId, taskId, entries);
  }

  async flush(): Promise<void> {
    await Promise.all([...this.writes, this.book.flush()]);
  }

  /** The floor the task is on, which is where its conversation is kept. */
  private floorOf(taskId: string): string | undefined {
    return this.tasks.get(taskId)?.floorId;
  }

  private track(write: Promise<unknown>): void {
    this.writes.add(write);
    void write.finally(() => this.writes.delete(write));
  }
}
