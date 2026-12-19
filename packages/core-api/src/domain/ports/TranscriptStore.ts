import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/StorageFailure';

/** Conversations by floor and id; a store that keeps them in memory may ignore the floor. */
export abstract class TranscriptStore {
  abstract load(
    floorId: string,
    id: string,
  ): Promise<Result<readonly TranscriptEntry[], StorageFailure>>;
  abstract save(
    floorId: string,
    id: string,
    entries: readonly TranscriptEntry[],
  ): Promise<Result<void, StorageFailure>>;
  abstract remove(floorId: string, id: string): Promise<Result<void, StorageFailure>>;
}
