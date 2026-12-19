import { Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { Floor } from '../../domain/models/Floor';
import type { StorageFailure } from '../../domain/models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles, type FloorRecords } from '../floor-split-repository/FloorDataFiles';
import { JsonFile } from '../json-file/JsonFile';
import type { FloorsRepository } from './FloorsRepository';

/** The floors of the office, each in the `floor.json` of its own folder. */
@Injectable()
export class JsonFloorsRepository implements FloorsRepository, FloorRecords {
  private loading: Promise<Map<string, Floor>> | undefined;
  private readonly files = new Map<string, JsonFile>();

  constructor(
    private readonly folder: OfficeDataFolder,
    private readonly floorFiles: FloorDataFiles,
  ) {
    floorFiles.register(this);
  }

  async list(): Promise<Result<readonly Floor[], StorageFailure>> {
    return Ok([...(await this.loaded()).values()]);
  }

  async get(id: string): Promise<Result<Floor | undefined, StorageFailure>> {
    return Ok((await this.loaded()).get(id));
  }

  async save(floor: Floor): Promise<Result<void, StorageFailure>> {
    const floors = await this.loaded();
    // A late save of a floor closed meanwhile is dropped, so the floor does not come back on the next start.
    if (this.floorFiles.wasRemoved(floor.id)) return Ok(undefined);
    floors.set(floor.id, floor);
    return this.fileOf(floor.id).write(floor);
  }

  async remove(id: string): Promise<Result<void, StorageFailure>> {
    const floors = await this.loaded();
    floors.delete(id);
    const file = this.files.get(id) ?? new JsonFile(this.folder.floorPath(id, 'floor.json'));
    await file.settled();
    this.files.delete(id);
    return file.remove();
  }

  async forgetFloor(floorId: string): Promise<void> {
    const floors = await this.loaded();
    await this.files.get(floorId)?.settled();
    floors.delete(floorId);
    this.files.delete(floorId);
  }

  private fileOf(id: string): JsonFile {
    let file = this.files.get(id);
    if (!file) {
      file = new JsonFile(this.folder.floorPath(id, 'floor.json'));
      this.files.set(id, file);
    }
    return file;
  }

  private loaded(): Promise<Map<string, Floor>> {
    this.loading ??= this.load();
    return this.loading;
  }

  private async load(): Promise<Map<string, Floor>> {
    const floors = new Map<string, Floor>();
    const ids = await this.floorFiles.floorIds();
    await Promise.all(
      ids.map(async (id) => {
        const [content, failure] = await this.fileOf(id).read();
        if (failure || !this.isFloor(content, id)) return;
        floors.set(id, content);
      }),
    );
    return floors;
  }

  private isFloor(content: unknown, id: string): content is Floor {
    return typeof content === 'object' && content !== null && 'id' in content && content.id === id;
  }
}
