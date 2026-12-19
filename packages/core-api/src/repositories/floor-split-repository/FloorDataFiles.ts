import { readdir, rm } from 'node:fs/promises';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { StorageFailure } from '../../domain/models/StorageFailure';
import { FloorDataFolders } from '../../domain/ports/FloorDataFolders';
import { JsonFile } from '../json-file/JsonFile';

/** A store that keeps records per floor and can let go of a floor's records. */
export interface FloorRecords {
  forgetFloor(floorId: string): Promise<void>;
}

/** The floor folders under the data folder: which floors have data, and removing one with everything in it. */
@Injectable()
export class FloorDataFiles extends FloorDataFolders {
  private readonly stores: FloorRecords[] = [];
  /** The floors removed in this run: a late write into one is dropped, so it cannot bring the folder back. */
  private readonly removed = new Set<string>();

  constructor(private readonly folder: OfficeDataFolder) {
    super();
  }

  register(records: FloorRecords): void {
    this.stores.push(records);
  }

  /**
   * The floors that have a folder whose floor.json names that folder. A folder without one, with one that cannot be read,
   * or with one of another floor (a copy under another name) is ignored, so no store reads or writes it.
   */
  async floorIds(): Promise<readonly string[]> {
    const entries = await readdir(this.folder.path('floors'), { withFileTypes: true }).catch(
      () => [],
    );
    const folders = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    const found = await Promise.all(folders.map((id) => this.holdsFloor(id)));
    return folders.filter((_, index) => found[index]);
  }

  /** Whether the floor was removed in this run; a floor id is never reused, so it stays removed until the office stops. */
  wasRemoved(floorId: string): boolean {
    return this.removed.has(floorId);
  }

  async remove(floorId: string): Promise<Result<void, StorageFailure>> {
    this.removed.add(floorId);
    try {
      await Promise.all(this.stores.map((store) => store.forgetFloor(floorId)));
      // A file held a moment (on Windows, by a virus scanner or an indexer) is tried again before the delete fails.
      await rm(this.folder.floorPath(floorId), {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 100,
      });
      return Ok(undefined);
    } catch (error) {
      return Fail(new StorageFailure(error));
    }
  }

  private async holdsFloor(id: string): Promise<boolean> {
    const [content] = await new JsonFile(this.folder.floorPath(id, 'floor.json')).read();
    return typeof content === 'object' && content !== null && 'id' in content && content.id === id;
  }
}
