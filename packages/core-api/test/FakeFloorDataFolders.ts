import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../src/domain/models/StorageFailure';
import type { FloorDataFolders } from '../src/domain/ports/FloorDataFolders';

/** Records the floors whose data folders were removed; a test can make removing fail, or look at the office as it removes. */
export class FakeFloorDataFolders implements FloorDataFolders {
  readonly removed: string[] = [];
  failing: StorageFailure | undefined;
  onRemove: (floorId: string) => void = () => undefined;

  async remove(floorId: string): Promise<Result<void, StorageFailure>> {
    this.onRemove(floorId);
    if (this.failing) return Fail(this.failing);
    this.removed.push(floorId);
    return Ok(undefined);
  }
}
