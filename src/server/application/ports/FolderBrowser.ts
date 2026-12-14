import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { FolderListing } from '#shared/contract/Folders';

import type { FolderExistsFailure } from '../../domain/models/floor/failures/FolderExistsFailure';
import type { FolderNotFoundFailure } from '../../domain/models/floor/failures/FolderNotFoundFailure';
import type { FolderNotWritableFailure } from '../../domain/models/floor/failures/FolderNotWritableFailure';
import type { InvalidFolderNameFailure } from '../../domain/models/floor/failures/InvalidFolderNameFailure';

export type { FolderListing };

export type CreateFolderFailure =
  | FolderNotFoundFailure
  | FolderExistsFailure
  | FolderNotWritableFailure
  | InvalidFolderNameFailure;

export type FolderBrowser = {
  list(path?: string): Promise<Result<FolderListing, FolderNotFoundFailure>>;
  /** Makes a sub-folder called `name` in the folder at `path`, and lists the new folder. */
  create(path: string, name: string): Promise<Result<FolderListing, CreateFolderFailure>>;
};
