import { existsSync } from 'node:fs';
import { constants, copyFile, mkdir, readFile, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * Files by their content hash, each kept once, cloned from where it was where the file system can: what snapshots and a
 * copy's base keep their files in.
 */
export class ContentStore {
  constructor(private readonly root: string) {}

  has(hash: string): boolean {
    return existsSync(this.pathOf(hash));
  }

  /** Keeps a file under its hash, unless it is kept already. */
  async put(file: string, hash: string): Promise<void> {
    if (this.has(hash)) return;
    const target = this.pathOf(hash);
    await mkdir(dirname(target), { recursive: true });
    const partial = `${target}.partial`;
    await copyFile(file, partial, constants.COPYFILE_FICLONE);
    await rename(partial, target);
  }

  read(hash: string): Promise<Buffer> {
    return readFile(this.pathOf(hash));
  }

  /** Writes a kept file to a path, cloned where the file system can. */
  async copyTo(hash: string, target: string): Promise<void> {
    await mkdir(dirname(target), { recursive: true });
    await copyFile(this.pathOf(hash), target, constants.COPYFILE_FICLONE);
  }

  private pathOf(hash: string): string {
    return join(this.root, hash.slice(0, 2), hash);
  }
}
