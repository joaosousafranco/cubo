import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { InvalidFreshStartFailure } from '../../models/InvalidFreshStartFailure';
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
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    if (task.status === 'closed')
      return Fail(new InvalidFreshStartFailure('A closed task cannot be started fresh.'));
    if (this.taskLifecycle.isActive(task))
      return Fail(new InvalidFreshStartFailure('Stop the task before starting it fresh.'));
    await this.runner.forget(taskId);
    // Read anew: a round (an event's, a scheduled run) may have started while the session closed, and wiping then would strip
    // the mark from a conversation that is taking the round in.
    const now = this.journal.get(taskId);
    if (!now || this.taskLifecycle.isActive(now))
      return Fail(new InvalidFreshStartFailure('Stop the task before starting it fresh.'));
    // Nothing is awaited between that re-read and the rewrite, so no round can slip in between.
    const place = this.taskLifecycle.placeOf(now);
    this.journal.rewrite(taskId, []);
    this.journal.addEntry(taskId, {
      kind: 'notice',
      severity: 'info',
      text: 'office:started-fresh',
    });
    const {
      sessionId: _session,
      eventRound: _eventRound,
      recap: _recap,
      review: _review,
      needsReply: _reply,
      checkpoints: _checkpoints,
      turnInterrupted: _interrupted,
      compactions: _compactions,
      doing: _doing,
      ...rest
    } = this.journal.get(taskId)!;
    this.journal.save({ ...rest, queuedMessages: [], plan: [] });
    // Dropped last: a round that starts during this await finds the task already fresh.
    await this.checkpoints.drop(place);
    return Ok(undefined);
  }
}
