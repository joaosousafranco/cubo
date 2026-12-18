import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/StorageFailure';

export abstract class TranscriptStore {
  abstract load(taskId: string): Promise<Result<readonly TranscriptEntry[], StorageFailure>>;
  abstract save(
    taskId: string,
    entries: readonly TranscriptEntry[],
  ): Promise<Result<void, StorageFailure>>;
  abstract remove(taskId: string): Promise<Result<void, StorageFailure>>;
}
