import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { FolderBrowser, FolderListing } from '../../application/ports/FolderBrowser';
import { FolderNotFoundFailure } from '../../domain/models/floor/failures/FolderNotFoundFailure';

const DRIVE_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export type FolderBrowserOptions = {
  readonly home?: string;
  readonly platform?: NodeJS.Platform;
  readonly exists?: (path: string) => Promise<boolean>;
};

export const pathExists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

export class NodeFolderBrowser implements FolderBrowser {
  private readonly home: string;
  private readonly platform: NodeJS.Platform;
  private readonly exists: (path: string) => Promise<boolean>;

  constructor(options: FolderBrowserOptions = {}) {
    this.home = options.home ?? homedir();
    this.platform = options.platform ?? process.platform;
    this.exists = options.exists ?? pathExists;
  }

  async list(path?: string): Promise<Result<FolderListing, FolderNotFoundFailure>> {
    const folder = resolve(path?.trim() || this.home);
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => undefined);
    if (!entries) return Fail(new FolderNotFoundFailure(folder));
    const folders = entries
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => ({ name: entry.name, path: join(folder, entry.name) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const parent = dirname(folder);
    return Ok({ path: folder, ...(parent === folder ? {} : { parent }), roots: await this.roots(), folders });
  }

  private async roots(): Promise<string[]> {
    if (this.platform !== 'win32') return ['/'];
    const drives = await Promise.all(
      [...DRIVE_LETTERS].map(async (letter) => {
        const drive = `${letter}:\\`;
        return (await this.exists(drive)) ? [drive] : [];
      }),
    );
    return drives.flat();
  }
}
