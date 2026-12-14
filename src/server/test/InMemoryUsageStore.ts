import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { StorageFailure } from '../domain/models/shared/failures/StorageFailure';
import type { UsageEntry } from '../domain/models/usage/UsageEntry';
import type { UsageStore } from '../domain/ports/UsageStore';

export class InMemoryUsageStore implements UsageStore {
  failing = false;

  constructor(public saved: readonly UsageEntry[] = []) {}

  async load(): Promise<Result<readonly UsageEntry[], StorageFailure>> {
    return this.failing ? Fail(new StorageFailure(new Error('disk'))) : Ok(this.saved);
  }

  async save(entries: readonly UsageEntry[]): Promise<Result<void, StorageFailure>> {
    this.saved = entries;
    return Ok(undefined);
  }
}
