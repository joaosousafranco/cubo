import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { TaskPlace } from '../models/TaskPlace';
import type { WorkspaceFailure } from '../models/WorkspaceFailure';

/**
 * The files of a task's folder as each turn left them, kept apart from the project (its own history is never touched), so
 * the task can be rewound. Each checkpoint is named by a label: the message that started the turn.
 */
export abstract class Checkpoints {
  /** Keeps the folder's files as they are now under the label. */
  abstract take(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<void, WorkspaceFailure>>;
  /** The files, written from the folder, that differ now from the checkpoint. */
  abstract changed(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<readonly string[], WorkspaceFailure>>;
  /** Puts the folder's files back as the checkpoint kept them: changed ones restored, new ones removed. */
  abstract restore(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<void, WorkspaceFailure>>;
  /** Forgets every checkpoint of the task. */
  abstract drop(place: TaskPlace): Promise<void>;
}
