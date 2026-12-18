import type { Stats } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

import { Injectable } from '@nestjs/common';

import type { FileStamps } from '../../domain/ports/FileStamps';

/** The most files a file trigger looks at; past it, the rest are left out. */
export const MAX_STAMPED_FILES = 5000;

const SKIPPED = new Set(['.git', 'node_modules']);

type Stamped = { readonly file: string; readonly info: Stats };

/** Stamps files by their size and when they last changed, skipping the git folder and installed packages. */
@Injectable()
export class NodeFileStamps implements FileStamps {
  protected readonly maxFiles: number = MAX_STAMPED_FILES;

  async stamps(root: string, paths: readonly string[]): Promise<string> {
    const lines = new Set<string>();
    for (const path of paths) {
      const files = await this.filesUnder(join(root, path));
      const stamped = await Promise.all(
        files.map(async (file) => ({ file, info: await this.statOf(file) })),
      );
      for (const { file, info } of stamped.filter((entry) => this.isStamped(entry))) {
        if (lines.size >= this.maxFiles) break;
        lines.add(`${relative(root, file).split(sep).join('/')}\t${info.mtimeMs}:${info.size}`);
      }
    }
    return [...lines].sort().join('\n');
  }

  private isStamped(entry: {
    readonly file: string;
    readonly info: Stats | undefined;
  }): entry is Stamped {
    return entry.info !== undefined;
  }

  private statOf(path: string): Promise<Stats | undefined> {
    return stat(path).then(
      (info) => info,
      () => undefined,
    );
  }

  private async filesUnder(path: string): Promise<string[]> {
    const info = await this.statOf(path);
    if (!info) return [];
    if (!info.isDirectory()) return [path];
    const entries = await readdir(path, { recursive: true, withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .filter(
        (file) =>
          !relative(path, file)
            .split(sep)
            .some((part) => SKIPPED.has(part)),
      );
  }
}
