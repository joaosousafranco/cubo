import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/shared/failures/StorageFailure';

export type Identified = { readonly id: string };

export type Repository<T extends Identified> = {
  list(): Promise<Result<readonly T[], StorageFailure>>;
  get(id: string): Promise<Result<T | undefined, StorageFailure>>;
  save(item: T): Promise<Result<void, StorageFailure>>;
  remove(id: string): Promise<Result<void, StorageFailure>>;
};
