import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { OfficeSettings } from '../domain/models/office/OfficeSettings';
import type { StorageFailure } from '../domain/models/shared/failures/StorageFailure';
import type { SettingsStore } from '../domain/ports/SettingsStore';

export class InMemorySettingsStore implements SettingsStore {
  failure: StorageFailure | undefined;

  constructor(public stored: OfficeSettings | undefined = undefined) {}

  async load(): Promise<Result<Partial<OfficeSettings> | undefined, StorageFailure>> {
    return this.failure ? Fail(this.failure) : Ok(this.stored);
  }

  async save(settings: OfficeSettings): Promise<Result<void, StorageFailure>> {
    if (this.failure) return Fail(this.failure);
    this.stored = settings;
    return Ok(undefined);
  }
}
