import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { StorageFailure } from '../domain/models/shared/failures/StorageFailure';
import type { WorkshopFolders } from '../domain/ports/WorkshopFolders';

/** Workshop folders in memory, `/workshops/<id>`; set `failing` to make creating or writing fail. */
export class FakeWorkshopFolders implements WorkshopFolders {
  readonly files = new Map<string, string>();
  readonly folders = new Set<string>();
  failing: 'create' | 'write' | undefined;
  cleared = false;
  /** Runs while a draft is read, as if the agent's turn and something else crossed. */
  whileReading: (() => Promise<void>) | undefined;

  async create(workshopId: string): Promise<Result<string, StorageFailure>> {
    if (this.failing === 'create') return Fail(new StorageFailure('disk full'));
    const folder = `/workshops/${workshopId}`;
    this.folders.add(folder);
    return Ok(folder);
  }

  async write(folder: string, name: string, text: string): Promise<Result<void, StorageFailure>> {
    if (this.failing === 'write') return Fail(new StorageFailure('disk full'));
    this.files.set(`${folder}/${name}`, text);
    return Ok(undefined);
  }

  async read(folder: string, name: string): Promise<string | undefined> {
    await this.whileReading?.();
    return this.files.get(`${folder}/${name}`);
  }

  async remove(folder: string): Promise<void> {
    this.folders.delete(folder);
    for (const path of [...this.files.keys()].filter((one) => one.startsWith(`${folder}/`))) this.files.delete(path);
  }

  async clear(): Promise<void> {
    this.cleared = true;
    this.folders.clear();
    this.files.clear();
  }
}
