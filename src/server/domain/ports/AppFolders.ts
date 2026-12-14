import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { AppFolderFailure } from '../models/app/failures/AppFolderFailure';

/** Reads the files of a folder an app is installed from. */
export type AppFolders = {
  /** A file's text, named without a folder; a failure when the folder or the file is not there or is too large. */
  read(folder: string, file: string, maxBytes: number): Promise<Result<string, AppFolderFailure>>;
};
