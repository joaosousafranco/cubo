import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { StorageFailure } from '../src/domain/models/StorageFailure';
import type { UsageEntry } from '../src/domain/models/UsageEntry';
import type { UsageStore } from '../src/domain/ports/UsageStore';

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
