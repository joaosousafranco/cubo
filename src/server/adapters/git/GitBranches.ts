import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { WorkspaceFailure } from '../../domain/models/workspace/WorkspaceFailure';
import type { Branches } from '../../domain/ports/Branches';
import { runGit } from './GitCommand';

/** Who the throw-away commit of a squash check is by; it is never kept on any branch. */
const SQUASH_AUTHOR = ['-c', 'user.name=Cubo', '-c', 'user.email=office@localhost'];

/** Task branches through git: merged without touching uncommitted work, followed after a fetch, or deleted. */
export class GitBranches implements Branches {
  constructor(private readonly git = 'git') {}

  async merge(repository: string, branch: string, base: string | undefined): Promise<Result<void, WorkspaceFailure>> {
    const [head, headFailure] = await runGit(repository, ['rev-parse', '--abbrev-ref', 'HEAD'], this.git);
    if (headFailure) return Fail(headFailure);
    const target = base ?? head.trim();
    if (head.trim() === target) {
      const [dirty] = await runGit(repository, ['status', '--porcelain', '--untracked-files=no'], this.git);
      if (dirty?.trim())
        return Fail(new WorkspaceFailure(`${target} has changes nobody committed; commit them first.`));
      return this.mergeIn(repository, branch);
    }
    // The base is not checked out here: it is merged in a checkout of its own, so nothing here moves.
    const folder = await mkdtemp(join(tmpdir(), 'office-merge-'));
    const checkout = join(folder, 'base');
    const [, addFailure] = await runGit(repository, ['worktree', 'add', checkout, target], this.git);
    if (addFailure) {
      await rm(folder, { recursive: true, force: true });
      return Fail(addFailure);
    }
    const merged = await this.mergeIn(checkout, branch);
    await runGit(repository, ['worktree', 'remove', '--force', checkout], this.git);
    await rm(folder, { recursive: true, force: true });
    return merged;
  }

  async merged(repository: string, branch: string, base: string | undefined): Promise<boolean> {
    await runGit(repository, ['fetch', '--quiet'], this.git);
    const target = base ?? 'HEAD';
    const [upstream] = await runGit(repository, ['rev-parse', '--abbrev-ref', `${target}@{upstream}`], this.git);
    for (const into of [target, ...(upstream ? [upstream.trim()] : [])]) {
      const [, notThere] = await runGit(repository, ['merge-base', '--is-ancestor', branch, into], this.git);
      if (!notThere || (await this.squashedInto(repository, branch, into))) return true;
    }
    return false;
  }

  /**
   * A branch squashed or rebased into the base leaves no commit of its own there, but its changes are: the branch's
   * changes, made into one commit on the commit it started from, are already in the base when git cherry marks it `-`.
   */
  private async squashedInto(repository: string, branch: string, into: string): Promise<boolean> {
    const [start, unrelated] = await runGit(repository, ['merge-base', into, branch], this.git);
    if (unrelated) return false;
    const [squash] = await runGit(
      repository,
      [...SQUASH_AUTHOR, 'commit-tree', `${branch}^{tree}`, '-p', start.trim(), '-m', 'Squash check'],
      this.git,
    );
    const [cherry] = await runGit(repository, ['cherry', into, squash!.trim()], this.git);
    return Boolean(cherry?.startsWith('-'));
  }

  async remove(repository: string, branch: string): Promise<Result<void, WorkspaceFailure>> {
    const [, failure] = await runGit(repository, ['branch', '-D', branch], this.git);
    return failure ? Fail(failure) : Ok(undefined);
  }

  private async mergeIn(folder: string, branch: string): Promise<Result<void, WorkspaceFailure>> {
    const [, failure] = await runGit(folder, ['merge', '--no-ff', '--no-edit', branch], this.git);
    if (!failure) return Ok(undefined);
    await runGit(folder, ['merge', '--abort'], this.git);
    return Fail(failure);
  }
}
