import type { FolderListing } from '@cubo/contract/contract/Folders';
import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { FolderExistsFailure } from '../models/FolderExistsFailure';
import type { FolderNotFoundFailure } from '../models/FolderNotFoundFailure';
import type { FolderNotReadableFailure } from '../models/FolderNotReadableFailure';
import type { FolderNotWritableFailure } from '../models/FolderNotWritableFailure';
import type { InvalidFolderNameFailure } from '../models/InvalidFolderNameFailure';

export type { FolderListing };

/** Why a folder cannot be listed: it is not there, or the person's account may not open it. */
export type ListFolderFailure = FolderNotFoundFailure | FolderNotReadableFailure;

export type CreateFolderFailure =
  | FolderNotFoundFailure
  | FolderNotReadableFailure
  | FolderExistsFailure
  | FolderNotWritableFailure
  | InvalidFolderNameFailure;

export abstract class FolderBrowser {
  abstract list(path?: string): Promise<Result<FolderListing, ListFolderFailure>>;
  /** Makes a sub-folder called `name` in the folder at `path`, and lists the new folder. */
  abstract create(path: string, name: string): Promise<Result<FolderListing, CreateFolderFailure>>;
}
