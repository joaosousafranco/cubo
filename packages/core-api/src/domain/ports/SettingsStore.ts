import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { OfficeSettings } from '../models/OfficeSettings';
import type { StorageFailure } from '../models/StorageFailure';

export abstract class SettingsStore {
  abstract load(): Promise<Result<Partial<OfficeSettings> | undefined, StorageFailure>>;
  abstract save(settings: OfficeSettings): Promise<Result<void, StorageFailure>>;
}
