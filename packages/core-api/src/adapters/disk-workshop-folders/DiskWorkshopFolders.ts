import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { StorageFailure } from '../../domain/models/StorageFailure';
import type { WorkshopFolders } from '../../domain/ports/WorkshopFolders';

/** The most of a draft the office reads back. */
const MAX_DRAFT_BYTES = 200_000;

/** Workshop folders under one root (`<data>/global/workshops/<id>`); only files right inside a folder are read or written. */
@Injectable()
export class DiskWorkshopFolders implements WorkshopFolders {
  private readonly root: string;

  constructor(folder: OfficeDataFolder) {
    this.root = folder.globalPath('workshops');
  }

  async create(workshopId: string): Promise<Result<string, StorageFailure>> {
    if (basename(workshopId) !== workshopId)
      return Fail(this.failed(`Invalid workshop id: ${workshopId}`));
    const folder = join(this.root, workshopId);
    try {
      await mkdir(folder, { recursive: true });
      return Ok(folder);
    } catch (error) {
      return Fail(this.failed(error));
    }
  }

  async write(folder: string, name: string, text: string): Promise<Result<void, StorageFailure>> {
    try {
      await writeFile(join(folder, basename(name)), text, 'utf8');
      return Ok(undefined);
    } catch (error) {
      return Fail(this.failed(error));
    }
  }

  async read(folder: string, name: string): Promise<string | undefined> {
    try {
      const text = await readFile(join(folder, basename(name)), 'utf8');
      return text.slice(0, MAX_DRAFT_BYTES);
    } catch {
      return undefined;
    }
  }

  async remove(folder: string): Promise<void> {
    await rm(folder, { recursive: true, force: true });
  }

  async clear(): Promise<void> {
    await rm(this.root, { recursive: true, force: true });
  }

  private failed(error: unknown): StorageFailure {
    return new StorageFailure(error instanceof Error ? error : new Error(String(error)));
  }
}
