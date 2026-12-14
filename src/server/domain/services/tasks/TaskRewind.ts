import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { RewindPreview, TurnCheckpoint } from '#shared/kernel/Rewind';

import type { Floor } from '../../models/floor/Floor';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import { InvalidRewindFailure } from '../../models/task/failures/InvalidRewindFailure';
import { TaskNotFoundFailure } from '../../models/task/failures/TaskNotFoundFailure';
import { entriesUpTo, filesTouched, recapOf } from '../../models/task/Rewind';
import { isActive, ownFolder, type Task } from '../../models/task/Task';
import type { Checkpoints } from '../../ports/Checkpoints';
import type { Repository } from '../../ports/Repository';
import type { TaskJournal } from './TaskJournal';
import type { TaskRunner } from './TaskRunner';

type Turn = { readonly task: Task; readonly checkpoint: TurnCheckpoint; readonly folder: string };

/**
 * Rewinds a task to one of its turns: its files go back to how the turn left them and its conversation ends there; the next
 * message starts a new session from a recap. In a floor's folder, where tasks share it (a task whose copy would be too
 * large, one that moved in), a rewind that would undo another task's work is refused.
 */
export class TaskRewind {
  constructor(
    private readonly journal: TaskJournal,
    private readonly runner: Pick<TaskRunner, 'forget'>,
    private readonly checkpoints: Checkpoints,
    private readonly floors: Repository<Floor>,
  ) {}

  /** What rewinding to the turn would do: the files it puts back, or the other task whose work it would undo. */
  async preview(taskId: string, entryId: string): Promise<Result<RewindPreview, Failure>> {
    const [turn, failure] = await this.turn(taskId, entryId);
    if (failure) return Fail(failure);
    const [files, changedFailure] = await this.checkpoints.changed(taskId, turn.folder, entryId);
    if (changedFailure) return Fail(changedFailure);
    const blockedBy = ownFolder(turn.task) ? undefined : await this.blockedBy(turn, files);
    return Ok({ files, ...(blockedBy ? { blockedBy } : {}) });
  }

  async rewind(taskId: string, entryId: string): Promise<Result<void, Failure>> {
    const [preview, previewFailure] = await this.preview(taskId, entryId);
    if (previewFailure) return Fail(previewFailure);
    if (preview.blockedBy) {
      const { title, file } = preview.blockedBy;
      return Fail(new InvalidRewindFailure(`${title} changed ${file} since then: rewinding would undo its work.`));
    }
    const [turn] = await this.turn(taskId, entryId);
    const [, restoreFailure] = await this.checkpoints.restore(taskId, turn!.folder, entryId);
    if (restoreFailure) return Fail(restoreFailure);
    const [entries, readFailure] = await this.journal.transcript(taskId);
    if (readFailure) return Fail(readFailure);
    const kept = entriesUpTo(entries, entryId);
    await this.runner.forget(taskId);
    this.journal.rewrite(taskId, kept);
    this.journal.addEntry(taskId, { kind: 'notice', severity: 'info', text: 'office:rewound' });
    const { sessionId: _session, review: _review, needsReply: _reply, ...task } = this.journal.get(taskId)!;
    const at = task.checkpoints!.findIndex((checkpoint) => checkpoint.entryId === entryId);
    this.journal.save({ ...task, checkpoints: task.checkpoints!.slice(0, at + 1), recap: recapOf(kept) });
    return Ok(undefined);
  }

  /** The task, the turn's checkpoint and the folder it works in, when the task can be rewound to it. */
  private async turn(taskId: string, entryId: string): Promise<Result<Turn, Failure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    if (isActive(task)) return Fail(new InvalidRewindFailure('Stop the task before rewinding it.'));
    if (task.status === 'closed') return Fail(new InvalidRewindFailure('A closed task cannot be rewound.'));
    const checkpoint = task.checkpoints?.find((each) => each.entryId === entryId);
    if (!checkpoint) return Fail(new InvalidRewindFailure('That turn has no checkpoint.'));
    const own = ownFolder(task);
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
      .filter((other) => other.floorId === task.floorId && other.id !== task.id && other.parentTaskId !== task.id);
    for (const other of others.filter((each) => !ownFolder(each))) {
      const [entries] = await this.journal.transcript(other.id);
      const touched = filesTouched(entries ?? [], checkpoint.at, folder);
      const file = files.find((each) => touched.has(each));
      if (file) return { taskId: other.id, title: other.title, file };
    }
    return undefined;
  }
}
