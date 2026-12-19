import { access, readdir, rm } from 'node:fs/promises';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { StorageFailure } from '../../domain/models/StorageFailure';
import { FloorDataFolders } from '../../domain/ports/FloorDataFolders';

/** A store that keeps records per floor and can let go of a floor's records. */
export interface FloorRecords {
  forgetFloor(floorId: string): Promise<void>;
}

/** The floor folders under the data folder: which floors have data, and removing one with everything in it. */
@Injectable()
export class FloorDataFiles extends FloorDataFolders {
  private readonly stores: FloorRecords[] = [];

  constructor(private readonly folder: OfficeDataFolder) {
    super();
  }

  register(records: FloorRecords): void {
    this.stores.push(records);
  }

  /** The floors that have a folder with a floor.json; a folder without one is ignored. */
  async floorIds(): Promise<readonly string[]> {
    const entries = await readdir(this.folder.path('floors'), { withFileTypes: true }).catch(
      () => [],
    );
    const folders = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    const found = await Promise.all(
      folders.map((id) =>
        access(this.folder.floorPath(id, 'floor.json')).then(
          () => true,
          () => false,
        ),
      ),
    );
    return folders.filter((_, index) => found[index]);
  }

  async remove(floorId: string): Promise<Result<void, StorageFailure>> {
    await Promise.all(this.stores.map((store) => store.forgetFloor(floorId)));
    try {
      await rm(this.folder.floorPath(floorId), { recursive: true, force: true });
      return Ok(undefined);
    } catch (error) {
      return Fail(new StorageFailure(error));
    }
  }
}
