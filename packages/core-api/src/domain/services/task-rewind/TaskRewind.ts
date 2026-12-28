import type { RewindPreview, TurnCheckpoint } from '@cubo/contract/kernel/Rewind';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { InvalidRewindFailure } from '../../models/InvalidRewindFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Rewind } from '../../models/Rewind';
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

type Turn = { readonly task: Task; readonly checkpoint: TurnCheckpoint; readonly folder: string };

/**
 * Rewinds a task to one of its turns: its files go back to how the turn left them and its conversation ends there; the next
 * message starts a new session from a recap. In a floor's folder, where tasks share it (a task whose copy would be too
 * large, one that moved in), a rewind that would undo another task's work is refused.
 */
@Injectable()
export class TaskRewind {
  constructor(
    private readonly journal: TaskJournal,
    private readonly runner: TaskRunner,
    private readonly checkpoints: Checkpoints,
    private readonly floors: FloorsRepository,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly rewindPlan: Rewind,
  ) {}

  /** What rewinding to the turn would do: the files it puts back, or the other task whose work it would undo. */
  async preview(taskId: string, entryId: string): Promise<Result<RewindPreview, Failure>> {
    const [previewed, failure] = await this.previewed(taskId, entryId);
    return failure ? Fail(failure) : Ok(previewed.preview);
  }

  async rewind(taskId: string, entryId: string): Promise<Result<void, Failure>> {
    const [, refused] = this.rewindable(taskId);
    if (refused) return Fail(refused);
    return this.runner.rewriting(taskId, (forget) => this.rewrite(taskId, entryId, forget));
  }

  /** The rewind itself, with the task held: all of it is checked again before anything changes. */
  private async rewrite(
    taskId: string,
    entryId: string,
    forget: () => Promise<void>,
  ): Promise<Result<void, Failure>> {
    const [previewed, previewFailure] = await this.previewed(taskId, entryId);
    if (previewFailure) return Fail(previewFailure);
    const { turn, preview } = previewed;
    if (preview.blockedBy) {
      const { title, file } = preview.blockedBy;
      return Fail(
        new InvalidRewindFailure(
          `${title} changed ${file} since then: rewinding would undo its work.`,
        ),
      );
    }
    const [, restoreFailure] = await this.checkpoints.restore(
      this.taskLifecycle.placeOf(turn.task),
      turn.folder,
      entryId,
    );
    if (restoreFailure) return Fail(restoreFailure);
    const [entries, readFailure] = await this.journal.transcript(taskId);
    if (readFailure) return Fail(readFailure);
    const kept = this.rewindPlan.entriesUpTo(entries, entryId);
    await forget();
    this.journal.rewrite(taskId, kept);
    this.journal.addEntry(taskId, { kind: 'notice', severity: 'info', text: 'office:rewound' });
    const {
      sessionId: _session,
      review: _review,
      needsReply: _reply,
      ...task
    } = this.journal.get(taskId)!;
    const at = task.checkpoints!.findIndex((checkpoint) => checkpoint.entryId === entryId);
    this.journal.save({
      ...task,
      checkpoints: task.checkpoints!.slice(0, at + 1),
      recap: this.rewindPlan.recapOf(kept),
    });
    return Ok(undefined);
  }

  /** The turn to rewind to, with what rewinding to it would do. */
  private async previewed(
    taskId: string,
    entryId: string,
  ): Promise<Result<{ turn: Turn; preview: RewindPreview }, Failure>> {
    const [turn, failure] = await this.turn(taskId, entryId);
    if (failure) return Fail(failure);
    const [files, changedFailure] = await this.checkpoints.changed(
      this.taskLifecycle.placeOf(turn.task),
      turn.folder,
      entryId,
    );
    if (changedFailure) return Fail(changedFailure);
    const blockedBy = this.taskLifecycle.ownFolder(turn.task)
      ? undefined
      : await this.blockedBy(turn, files);
    return Ok({ turn, preview: { files, ...(blockedBy ? { blockedBy } : {}) } });
  }

  /** The task, when it is at rest and open. */
  private rewindable(taskId: string): Result<Task, Failure> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    if (this.taskLifecycle.isActive(task))
      return Fail(new InvalidRewindFailure('Stop the task before rewinding it.'));
    if (task.status === 'closed')
      return Fail(new InvalidRewindFailure('A closed task cannot be rewound.'));
    return Ok(task);
  }

  /** The task, the turn's checkpoint and the folder it works in, when the task can be rewound to it. */
  private async turn(taskId: string, entryId: string): Promise<Result<Turn, Failure>> {
    const [task, refused] = this.rewindable(taskId);
    if (refused) return Fail(refused);
    const checkpoint = task.checkpoints?.find((each) => each.entryId === entryId);
    if (!checkpoint) return Fail(new InvalidRewindFailure('That turn has no checkpoint.'));
    const own = this.taskLifecycle.ownFolder(task);
    if (own) return Ok({ task, checkpoint, folder: own });
    const [floor, floorFailure] = await this.floors.get(task.floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(task.floorId));
    return Ok({ task, checkpoint, folder: floor.path });
  }

  /** The first other task in the folder that touched one of the files since the turn: its own sub-tasks are its work. */
  private async blockedBy(
    { task, checkpoint, folder }: Turn,
    files: readonly string[],
  ): Promise<RewindPreview['blockedBy']> {
    const others = this.journal
      .all()
      .filter(
        (other) =>
          other.floorId === task.floorId && other.id !== task.id && other.parentTaskId !== task.id,
      );
    for (const other of others.filter((each) => !this.taskLifecycle.ownFolder(each))) {
      const [entries] = await this.journal.transcript(other.id);
      const touched = this.rewindPlan.filesTouched(entries ?? [], checkpoint.at, folder);
      const file = files.find((each) => touched.has(each));
      if (file) return { taskId: other.id, title: other.title, file };
    }
    return undefined;
  }
}
