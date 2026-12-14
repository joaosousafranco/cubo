import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { FolderListing } from '#shared/contract/Folders';

import type { FolderNotFoundFailure } from '../../domain/models/floor/failures/FolderNotFoundFailure';

export type { FolderListing };

export type FolderBrowser = {
  list(path?: string): Promise<Result<FolderListing, FolderNotFoundFailure>>;
};
