import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/StorageFailure';

/** Where the office keeps whose name the next hire gets, so the round goes on where it left off after a restart. */
export abstract class NameTurnStore {
  abstract load(): Promise<Result<number | undefined, StorageFailure>>;
  abstract save(turn: number): Promise<Result<void, StorageFailure>>;
}
