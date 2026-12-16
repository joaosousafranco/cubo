import { access, constants, realpath, stat } from 'node:fs/promises';
import { resolve } from 'node:path';

import { type AccessSystem, accessSystemOf } from '#shared/kernel/FolderAccess';

import { isAccessRefused } from '../../domain/models/workspace/FolderAccessFailure';
import type { FloorGit } from '../../domain/models/workspace/Worktree';
import type { FolderAccessLevel, FolderInspector } from '../../domain/ports/System';
import { codeOf } from '../files/FolderSnapshot';
import { runGit } from '../git/GitCommand';

export class NodeFolderInspector implements FolderInspector {
  readonly system: AccessSystem;

  constructor(
    private readonly git = 'git',
    platform: NodeJS.Platform = process.platform,
  ) {
    this.system = accessSystemOf(platform);
  }

  /** Whether the folder is there, and whether the person's account may open it (list and enter) and write in it. */
  async access(path: string): Promise<FolderAccessLevel> {
    const info = await stat(path).then(
      (found) => (found.isDirectory() ? 'folder' : 'missing'),
      // A folder inside one the account may not enter cannot even be looked at.
      (error: unknown) => (isAccessRefused(codeOf(error)) ? 'unreadable' : 'missing'),
    );
    if (info !== 'folder') return info;
    if (!(await allows(path, constants.R_OK | constants.X_OK))) return 'unreadable';
    return (await allows(path, constants.W_OK)) ? 'full' : 'readOnly';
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

function allows(path: string, mode: number): Promise<boolean> {
  return access(path, mode).then(
    () => true,
    () => false,
  );
}

/**
 * Git prints the top folder with its links resolved and forward slashes, so compare where both really are. Without regard to
 * case: Windows and macOS folders ignore it, and a repository's top differing from the folder only by case does not happen.
 */
async function samePlace(a: string, b: string): Promise<boolean> {
  const [first, second] = await Promise.all([a, b].map((path) => realpath(resolve(path))));
  return first!.toLowerCase() === second!.toLowerCase();
}
