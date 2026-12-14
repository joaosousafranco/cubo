import { existsSync } from 'node:fs';
import { rmdir } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { WorkspaceFailure } from '../../domain/models/workspace/WorkspaceFailure';
import type { Worktree } from '../../domain/models/workspace/Worktree';
import type { Worktrees } from '../../domain/ports/Worktrees';
import { runGit } from './GitCommand';

/** Worktrees next to the repository, in `<repo>.worktrees/<slug>`, each on its own branch. */
export class GitWorktrees implements Worktrees {
  constructor(private readonly git = 'git') {}

  async create(
    repository: string,
    name: { readonly slug: string; readonly branch: string },
    baseBranch: string | undefined,
  ): Promise<Result<Worktree, WorkspaceFailure>> {
    const root = resolve(repository);
    const path = join(worktreesFolder(root), name.slug);
    if (existsSync(path)) return Fail(new WorkspaceFailure(`A worktree already exists at ${path}.`));
    const args = ['worktree', 'add', '-b', name.branch, path, ...(baseBranch ? [baseBranch] : [])];
    const [, failure] = await runGit(root, args, this.git);
    return failure ? Fail(failure) : Ok({ repository: root, path, branch: name.branch });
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
