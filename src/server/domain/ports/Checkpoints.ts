import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { WorkspaceFailure } from '../models/workspace/WorkspaceFailure';

/**
 * The files of a task's folder as each turn left them, kept apart from the project (its own history is never touched), so
 * the task can be rewound. Each checkpoint is named by a label: the message that started the turn.
 */
export type Checkpoints = {
  /** Keeps the folder's files as they are now under the label. */
  take(taskId: string, folder: string, label: string): Promise<Result<void, WorkspaceFailure>>;
  /** The files, written from the folder, that differ now from the checkpoint. */
  changed(taskId: string, folder: string, label: string): Promise<Result<readonly string[], WorkspaceFailure>>;
  /** Puts the folder's files back as the checkpoint kept them: changed ones restored, new ones removed. */
  restore(taskId: string, folder: string, label: string): Promise<Result<void, WorkspaceFailure>>;
  /** Forgets every checkpoint of the task. */
  drop(taskId: string): Promise<void>;
};
