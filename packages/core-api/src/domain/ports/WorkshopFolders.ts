import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/StorageFailure';

/** The scratch folders workshops write their drafts in, one each, under the office's own data. */
export abstract class WorkshopFolders {
  /** A new, empty folder for the workshop; its path. */
  abstract create(workshopId: string): Promise<Result<string, StorageFailure>>;
  abstract write(folder: string, name: string, text: string): Promise<Result<void, StorageFailure>>;
  /** A file of the folder; nothing when it is not there (yet). */
  abstract read(folder: string, name: string): Promise<string | undefined>;
  abstract remove(folder: string): Promise<void>;
  /** Deletes every workshop folder: what is left from a run that ended. */
  abstract clear(): Promise<void>;
}
