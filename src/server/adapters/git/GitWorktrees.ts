import { existsSync } from 'node:fs';
import { access, constants, lstat, rmdir } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { accessSystemOf, makeFolderFixFor } from '#shared/kernel/FolderAccess';

import {
  type AccessRefusal,
  FolderAccessFailure,
  isAccessRefused,
} from '../../domain/models/workspace/FolderAccessFailure';
import { WorkspaceFailure } from '../../domain/models/workspace/WorkspaceFailure';
import type { Worktree } from '../../domain/models/workspace/Worktree';
import type { Worktrees } from '../../domain/ports/Worktrees';
import { codeOf } from '../files/FolderSnapshot';
import { runGit } from './GitCommand';

/** Worktrees next to the repository, in `<repo>.worktrees/<slug>`, each on its own branch. */
export class GitWorktrees implements Worktrees {
  constructor(
    private readonly git = 'git',
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  async create(
    repository: string,
    name: { readonly slug: string; readonly branch: string },
    baseBranch: string | undefined,
  ): Promise<Result<Worktree, WorkspaceFailure | FolderAccessFailure>> {
    const root = resolve(repository);
    const folder = worktreesFolder(root);
    const path = join(folder, name.slug);
    if (existsSync(path)) return Fail(new WorkspaceFailure(`A worktree already exists at ${path}.`));
    const refused = await this.refusedAt(folder);
    if (refused) return Fail(refused);
    const args = ['worktree', 'add', '-b', name.branch, path, ...(baseBranch ? [baseBranch] : [])];
    const [, failure] = await runGit(root, args, this.git);
    return failure ? Fail(failure) : Ok({ repository: root, path, branch: name.branch });
  }

  /**
   * Whether the person's account may not write where the worktrees go: in their folder, or beside the repository to make
   * it; git would fail on it with a message of its own.
   */
  private async refusedAt(folder: string): Promise<FolderAccessFailure | undefined> {
    const where = existsSync(folder) ? folder : dirname(folder);
    const code = await access(where, constants.W_OK).then(
      () => '',
      (error: unknown) => codeOf(error),
    );
    if (!isAccessRefused(code)) return undefined;
    const system = accessSystemOf(this.platform);
    // A folder of worktrees that is a link gets no fix: the command would hand over whatever it leads to.
    const linked = where === folder && (await lstat(folder)).isSymbolicLink();
    const fix = linked ? undefined : makeFolderFixFor(system, folder);
    const refusal: AccessRefusal = { path: '', at: where, operation: where === folder ? 'write' : 'create', code };
    return new FolderAccessFailure(where, [refusal], system, { need: 'write', ...(fix ? { fix } : {}) });
  }

  async remove(worktree: Worktree): Promise<Result<void, WorkspaceFailure>> {
    const [, failure] = await runGit(worktree.repository, ['worktree', 'remove', worktree.path], this.git);
    return failure ? Fail(failure) : Ok(undefined);
  }

  async tidy(repository: string): Promise<void> {
    const root = resolve(repository);
    await runGit(root, ['worktree', 'prune'], this.git);
    // rmdir only takes an empty folder: one still holding a worktree stays, and so does its work.
    await rmdir(worktreesFolder(root)).catch(() => undefined);
  }
}

/** Where a repository's worktrees go: `<repo>.worktrees`, beside it. */
function worktreesFolder(root: string): string {
  return join(dirname(root), `${basename(root)}.worktrees`);
}
