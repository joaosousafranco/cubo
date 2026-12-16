import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { FolderListing } from '#shared/contract/Folders';

import type { FolderExistsFailure } from '../../domain/models/floor/failures/FolderExistsFailure';
import type { FolderNotFoundFailure } from '../../domain/models/floor/failures/FolderNotFoundFailure';
import type { FolderNotReadableFailure } from '../../domain/models/floor/failures/FolderNotReadableFailure';
import type { FolderNotWritableFailure } from '../../domain/models/floor/failures/FolderNotWritableFailure';
import type { InvalidFolderNameFailure } from '../../domain/models/floor/failures/InvalidFolderNameFailure';

export type { FolderListing };

/** Why a folder cannot be listed: it is not there, or the person's account may not open it. */
export type ListFolderFailure = FolderNotFoundFailure | FolderNotReadableFailure;

export type CreateFolderFailure =
  | FolderNotFoundFailure
  | FolderNotReadableFailure
  | FolderExistsFailure
  | FolderNotWritableFailure
  | InvalidFolderNameFailure;

export type FolderBrowser = {
  list(path?: string): Promise<Result<FolderListing, ListFolderFailure>>;
  /** Makes a sub-folder called `name` in the folder at `path`, and lists the new folder. */
  create(path: string, name: string): Promise<Result<FolderListing, CreateFolderFailure>>;
};
