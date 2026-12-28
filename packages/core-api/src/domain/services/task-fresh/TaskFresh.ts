import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidFreshStartFailure } from '../../models/InvalidFreshStartFailure';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Checkpoints } from '../../ports/Checkpoints';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRunner } from '../task-runner/TaskRunner';

/**
 * Starts a task over, for the user: its conversation is gone, its session closes and the next message starts a new one with
 * nothing carried. It is the only way a task that ran an event round stops being held to careful mode (while its automation
 * still starts on events it stays careful). Its files, repeat and sub-tasks are not touched.
 */
@Injectable()
export class TaskFresh {
  constructor(
    private readonly journal: TaskJournal,
    private readonly runner: TaskRunner,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly checkpoints: Checkpoints,
  ) {}

  async startFresh(
    taskId: string,
  ): Promise<Result<void, TaskNotFoundFailure | InvalidFreshStartFailure>> {
    const [task, refused] = this.atRest(taskId);
    if (refused) return Fail(refused);
    // What is queued on a task at rest goes with its conversation; what waits because the task is busy is still on its way.
    const dropped = this.runner.isBusy(taskId) ? [] : task.queuedMessages;
    return this.runner.rewriting(taskId, (forget) => this.wipe(taskId, dropped, forget));
  }

  /** The task, when it is there, open and at rest. */
  private atRest(taskId: string): Result<Task, TaskNotFoundFailure | InvalidFreshStartFailure> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    if (task.status === 'closed')
      return Fail(new InvalidFreshStartFailure('A closed task cannot be started fresh.'));
    if (this.taskLifecycle.isActive(task))
      return Fail(new InvalidFreshStartFailure('Stop the task before starting it fresh.'));
    return Ok(task);
  }

  /** The fresh start itself, with the task held: no turn or round of it begins before this is done. */
  private async wipe(
    taskId: string,
    dropped: readonly string[],
    forget: () => Promise<void>,
  ): Promise<Result<void, TaskNotFoundFailure | InvalidFreshStartFailure>> {
    const [task, refused] = this.atRest(taskId);
    if (refused) return Fail(refused);
    await forget();
    const place = this.taskLifecycle.placeOf(task);
    this.journal.rewrite(taskId, []);
    this.journal.addEntry(taskId, {
      kind: 'notice',
      severity: 'info',
      text: 'office:started-fresh',
    });
    const {
      sessionId: _session,
      eventRound,
      recap: _recap,
      review: _review,
      needsReply: _reply,
      checkpoints: _checkpoints,
      turnInterrupted: _interrupted,
      compactions: _compactions,
      doing: _doing,
      ...rest
    } = this.journal.get(taskId)!;
    const queuedMessages = this.without(rest.queuedMessages, dropped);
    this.journal.save({
      ...rest,
      queuedMessages,
      plan: [],
      // What still goes in may be an event round's, which keeps the task careful.
      ...(eventRound && queuedMessages.length > 0 ? { eventRound } : {}),
    });
    await this.checkpoints.drop(place);
    return Ok(undefined);
  }

  /** The queue less the messages given, one for each: one taken back meanwhile takes no other with it. */
  private without(queue: readonly string[], messages: readonly string[]): readonly string[] {
    const kept = [...queue];
    for (const message of messages) {
      const at = kept.indexOf(message);
      if (at >= 0) kept.splice(at, 1);
    }
    return kept;
  }
}
