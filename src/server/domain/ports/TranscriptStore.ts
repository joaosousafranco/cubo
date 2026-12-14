import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { TranscriptEntry } from '#shared/kernel/Transcript';

import type { StorageFailure } from '../models/shared/failures/StorageFailure';

export type TranscriptStore = {
  load(taskId: string): Promise<Result<readonly TranscriptEntry[], StorageFailure>>;
  save(taskId: string, entries: readonly TranscriptEntry[]): Promise<Result<void, StorageFailure>>;
  remove(taskId: string): Promise<Result<void, StorageFailure>>;
};
