import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/StorageFailure';

/** The folders the office keeps per floor: what removing a floor takes away. */
export abstract class FloorDataFolders {
  abstract remove(floorId: string): Promise<Result<void, StorageFailure>>;
}
