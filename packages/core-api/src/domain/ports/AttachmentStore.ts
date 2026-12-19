import type { Attachment } from '@cubo/contract/kernel/Attachments';
import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/StorageFailure';
import type { TaskPlace } from '../models/TaskPlace';
import type { WorkspaceFailure } from '../models/WorkspaceFailure';

/**
 * Attachments on their way to an agent: kept with their task until its next turn takes them (a queued task keeps them until
 * its first message), and files put in the task's folder for the agent to read.
 */
export abstract class AttachmentStore {
  abstract keep(
    place: TaskPlace,
    attachments: readonly Attachment[],
  ): Promise<Result<void, StorageFailure>>;
  /** The task's kept attachments, in the order they came; they are no longer kept. */
  abstract take(place: TaskPlace): Promise<readonly Attachment[]>;
  abstract discard(place: TaskPlace): Promise<void>;
  /** Writes the files in the folder, kept out of git, and gives where each went, relative to the folder. */
  abstract stage(
    folder: string,
    attachments: readonly Attachment[],
  ): Promise<Result<readonly string[], WorkspaceFailure>>;
}
