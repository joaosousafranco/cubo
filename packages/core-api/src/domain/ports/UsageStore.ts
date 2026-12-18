import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/StorageFailure';
import type { UsageEntry } from '../models/UsageEntry';

/** The token ledger, kept across runs. */
export abstract class UsageStore {
  abstract load(): Promise<Result<readonly UsageEntry[], StorageFailure>>;
  abstract save(entries: readonly UsageEntry[]): Promise<Result<void, StorageFailure>>;
}
