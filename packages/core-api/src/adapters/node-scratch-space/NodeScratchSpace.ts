import type { Dirent } from 'node:fs';
import { lstat, mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { ScratchSpace } from '../../domain/ports/ScratchSpace';

/**
 * How old a folder whose name says no office, as an earlier one made them, is before it is taken for left behind: far
 * longer than anything run in one may take.
 */
export const UNOWNED_SCRATCH_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** `<kind>-<process id of the office>-<6 random characters>`, as folders are named. */
const OWNED_NAME = /^[a-z][a-z-]*-(\d+)-[A-Za-z0-9]{6}$/;
/** `<kind>-<6 random characters>`. */
const UNOWNED_NAME = /^[a-z][a-z-]*-[A-Za-z0-9]{6}$/;

/** Scratch folders under the office's data folder; a leftover one does no harm, so removing never fails. */
@Injectable()
export class NodeScratchSpace implements ScratchSpace {
  private readonly root: string;

  constructor(folder: OfficeDataFolder) {
    this.root = folder.globalPath('scratch');
  }

  async create(kind: string): Promise<string> {
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    return mkdtemp(join(this.root, `${kind}-${process.pid}-`));
  }

  async remove(path: string): Promise<void> {
    await rm(path, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }

  /**
   * Run before this office makes any. Offices can share a data folder (one from the command line beside the desktop
   * app's), so a folder names the process that made it and stays while that runs. Only real folders with the office's
   * names are removed, nothing through a link; what cannot be read or removed stays.
   */
  async clear(): Promise<void> {
    try {
      if (!(await lstat(this.root)).isDirectory()) return;
      for (const entry of await readdir(this.root, { withFileTypes: true })) {
        if (await this.leftBehind(entry)) await this.remove(join(this.root, entry.name));
      }
    } catch {
      // Nothing to clear, or it cannot be: a leftover folder does no harm.
    }
  }

  protected isRunning(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      // Another account's process cannot be signalled, but it is there.
      return error instanceof Error && 'code' in error && error.code === 'EPERM';
    }
  }

  private async leftBehind(entry: Dirent): Promise<boolean> {
    if (!entry.isDirectory()) return false;
    const owner = OWNED_NAME.exec(entry.name)?.[1];
    // This office has made none yet: one with its process id is from an office that had the same before.
    if (owner) return Number(owner) === process.pid || !this.isRunning(Number(owner));
    if (!UNOWNED_NAME.test(entry.name)) return false;
    const { mtimeMs } = await lstat(join(this.root, entry.name));
    return Date.now() - mtimeMs > UNOWNED_SCRATCH_MAX_AGE_MS;
  }
}
