import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/shared/failures/StorageFailure';

/** Where the office keeps whose name the next hire gets, so the round goes on where it left off after a restart. */
export type NameTurnStore = {
  load(): Promise<Result<number | undefined, StorageFailure>>;
  save(turn: number): Promise<Result<void, StorageFailure>>;
};
