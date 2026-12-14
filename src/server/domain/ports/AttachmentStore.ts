import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { Attachment } from '#shared/kernel/Attachments';

import type { StorageFailure } from '../models/shared/failures/StorageFailure';
import type { WorkspaceFailure } from '../models/workspace/WorkspaceFailure';

/**
 * Attachments on their way to an agent: kept with their task until its next turn takes them (a queued task keeps them until
 * its first message), and files put in the task's folder for the agent to read.
 */
export type AttachmentStore = {
  keep(taskId: string, attachments: readonly Attachment[]): Promise<Result<void, StorageFailure>>;
  /** The task's kept attachments, in the order they came; they are no longer kept. */
  take(taskId: string): Promise<readonly Attachment[]>;
  discard(taskId: string): Promise<void>;
  /** Writes the files in the folder, kept out of git, and gives where each went, relative to the folder. */
  stage(folder: string, attachments: readonly Attachment[]): Promise<Result<readonly string[], WorkspaceFailure>>;
};
