import { realpath, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

import type { FloorGit } from '../../domain/models/workspace/Worktree';
import type { FolderInspector } from '../../domain/ports/System';
import { runGit } from '../git/GitCommand';

export class NodeFolderInspector implements FolderInspector {
  constructor(private readonly git = 'git') {}

  async isDirectory(path: string): Promise<boolean> {
    try {
      return (await stat(path)).isDirectory();
    } catch {
      return false;
    }
  }

  /** A git floor is the top of a repository; a folder inside one is not, so its tasks share it. */
  async repository(path: string): Promise<FloorGit | undefined> {
    const folder = resolve(path);
    const [top] = await runGit(folder, ['rev-parse', '--show-toplevel'], this.git);
    if (top === undefined || !(await samePlace(top.trim(), folder))) return undefined;
    const [branch] = await runGit(folder, ['rev-parse', '--abbrev-ref', 'HEAD'], this.git);
    const current = branch?.trim();
    return current && current !== 'HEAD' ? { baseBranch: current } : {};
  }
}

/**
 * Git prints the top folder with its links resolved and forward slashes, so compare where both really are. Without regard to
 * case: Windows and macOS folders ignore it, and a repository's top differing from the folder only by case does not happen.
 */
async function samePlace(a: string, b: string): Promise<boolean> {
  const [first, second] = await Promise.all([a, b].map((path) => realpath(resolve(path))));
  return first!.toLowerCase() === second!.toLowerCase();
}
