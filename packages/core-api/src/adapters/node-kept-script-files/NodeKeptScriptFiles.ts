import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { FileNotFoundFailure } from '../../domain/models/FileNotFoundFailure';
import type { ScriptPlace } from '../../domain/models/KeptScript';
import { StorageFailure } from '../../domain/models/StorageFailure';
import type { KeptScriptFiles } from '../../domain/ports/KeptScriptFiles';

const SCRIPTS = 'scripts';
const MISSING = z.object({ code: z.literal('ENOENT') });

/** Kept scripts as files under the data folder: `floors/<floorId>/scripts` and `global/scripts`. */
@Injectable()
export class NodeKeptScriptFiles implements KeptScriptFiles {
  constructor(private readonly folder: OfficeDataFolder) {}

  pathOf(place: ScriptPlace, file: string): string {
    return place.scope === 'global'
      ? this.folder.globalPath(SCRIPTS, file)
      : this.folder.floorPath(place.floorId, SCRIPTS, file);
  }

  async write(
    place: ScriptPlace,
    file: string,
    text: string,
  ): Promise<Result<void, StorageFailure>> {
    const path = this.pathOf(place, file);
    return this.attempt(async () => {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text, 'utf8');
    });
  }

  async read(
    place: ScriptPlace,
    file: string,
  ): Promise<Result<string, StorageFailure | FileNotFoundFailure>> {
    const path = this.pathOf(place, file);
    try {
      return Ok(await readFile(path, 'utf8'));
    } catch (error) {
      return Fail(
        this.isMissing(error) ? new FileNotFoundFailure(path) : new StorageFailure(error),
      );
    }
  }

  async move(
    from: ScriptPlace,
    fromFile: string,
    to: ScriptPlace,
    toFile: string,
  ): Promise<Result<void, StorageFailure>> {
    const target = this.pathOf(to, toFile);
    return this.attempt(async () => {
      await mkdir(dirname(target), { recursive: true });
      await rename(this.pathOf(from, fromFile), target);
    });
  }

  async remove(place: ScriptPlace, file: string): Promise<Result<void, StorageFailure>> {
    const path = this.pathOf(place, file);
    return this.attempt(async () => {
      try {
        await rm(path);
      } catch (error) {
        if (!this.isMissing(error)) throw error;
      }
    });
  }

  async exists(place: ScriptPlace, file: string): Promise<boolean> {
    try {
      return (await stat(this.pathOf(place, file))).isFile();
    } catch {
      return false;
    }
  }

  async removeFloor(floorId: string): Promise<Result<void, StorageFailure>> {
    const path = this.folder.floorPath(floorId);
    return this.attempt(async () => {
      try {
        await rm(path, { recursive: true });
      } catch (error) {
        if (!this.isMissing(error)) throw error;
      }
    });
  }

  private async attempt(work: () => Promise<void>): Promise<Result<void, StorageFailure>> {
    try {
      await work();
      return Ok(undefined);
    } catch (error) {
      return Fail(new StorageFailure(error));
    }
  }

  private isMissing(error: unknown): boolean {
    return MISSING.safeParse(error).success;
  }
}
