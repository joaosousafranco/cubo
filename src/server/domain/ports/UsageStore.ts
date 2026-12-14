import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/shared/failures/StorageFailure';
import type { UsageEntry } from '../models/usage/UsageEntry';

/** The token ledger, kept across runs. */
export type UsageStore = {
  load(): Promise<Result<readonly UsageEntry[], StorageFailure>>;
  save(entries: readonly UsageEntry[]): Promise<Result<void, StorageFailure>>;
};
