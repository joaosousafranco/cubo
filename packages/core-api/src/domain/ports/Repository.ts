import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/StorageFailure';

export type Identified = { readonly id: string };

export abstract class Repository<T extends Identified> {
  abstract list(): Promise<Result<readonly T[], StorageFailure>>;
  abstract get(id: string): Promise<Result<T | undefined, StorageFailure>>;
  abstract save(item: T): Promise<Result<void, StorageFailure>>;
  abstract remove(id: string): Promise<Result<void, StorageFailure>>;
}
