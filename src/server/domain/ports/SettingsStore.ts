import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { OfficeSettings } from '../models/office/OfficeSettings';
import type { StorageFailure } from '../models/shared/failures/StorageFailure';

export type SettingsStore = {
  load(): Promise<Result<Partial<OfficeSettings> | undefined, StorageFailure>>;
  save(settings: OfficeSettings): Promise<Result<void, StorageFailure>>;
};
