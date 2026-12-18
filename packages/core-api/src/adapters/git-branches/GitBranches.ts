import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import type { Branches } from '../../domain/ports/Branches';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { GitCommand } from '../git-command/GitCommand';

/** Who the throw-away commit of a squash check is by; it is never kept on any branch. */
const SQUASH_AUTHOR = ['-c', 'user.name=Cubo', '-c', 'user.email=office@localhost'];

/** Task branches through git: merged without touching uncommitted work, followed after a fetch, or deleted. */
@Injectable()
export class GitBranches implements Branches {
  constructor(private readonly git: GitCommand) {}

  async merge(
    repository: string,
    branch: string,
    base: string | undefined,
  ): Promise<Result<void, WorkspaceFailure>> {
    const [head, headFailure] = await this.git.run(repository, [
      'rev-parse',
      '--abbrev-ref',
      'HEAD',
    ]);
    if (headFailure) return Fail(headFailure);
    const target = base ?? head.trim();
    if (head.trim() === target) {
      const [dirty] = await this.git.run(repository, [
        'status',
        '--porcelain',
        '--untracked-files=no',
      ]);
      if (dirty?.trim())
        return Fail(
          new WorkspaceFailure(`${target} has changes nobody committed; commit them first.`),
        );
      return this.mergeIn(repository, branch);
    }
    // The base is not checked out here: it is merged in a checkout of its own, so nothing here moves.
    const folder = await mkdtemp(join(tmpdir(), 'office-merge-'));
    const checkout = join(folder, 'base');
    const [, addFailure] = await this.git.run(repository, ['worktree', 'add', checkout, target]);
    if (addFailure) {
      await rm(folder, { recursive: true, force: true });
      return Fail(addFailure);
    }
    const merged = await this.mergeIn(checkout, branch);
    await this.git.run(repository, ['worktree', 'remove', '--force', checkout]);
    await rm(folder, { recursive: true, force: true });
    return merged;
  }

  async merged(repository: string, branch: string, base: string | undefined): Promise<boolean> {
    await this.git.run(repository, ['fetch', '--quiet']);
    const target = base ?? 'HEAD';
    const [upstream] = await this.git.run(repository, [
      'rev-parse',
      '--abbrev-ref',
      `${target}@{upstream}`,
    ]);
    for (const into of [target, ...(upstream ? [upstream.trim()] : [])]) {
      const [, notThere] = await this.git.run(repository, [
        'merge-base',
        '--is-ancestor',
        branch,
        into,
      ]);
      if (!notThere || (await this.squashedInto(repository, branch, into))) return true;
    }
    return false;
  }

  /**
   * A branch squashed or rebased into the base leaves no commit of its own there, but its changes are: the branch's
   * changes, made into one commit on the commit it started from, are already in the base when git cherry marks it `-`.
   */
  private async squashedInto(repository: string, branch: string, into: string): Promise<boolean> {
    const [start, unrelated] = await this.git.run(repository, ['merge-base', into, branch]);
    if (unrelated) return false;
    const [squash] = await this.git.run(repository, [
      ...SQUASH_AUTHOR,
      'commit-tree',
      `${branch}^{tree}`,
      '-p',
      start.trim(),
      '-m',
      'Squash check',
    ]);
    const [cherry] = await this.git.run(repository, ['cherry', into, squash!.trim()]);
    return Boolean(cherry?.startsWith('-'));
  }

  async remove(repository: string, branch: string): Promise<Result<void, WorkspaceFailure>> {
    const [, failure] = await this.git.run(repository, ['branch', '-D', branch]);
    return failure ? Fail(failure) : Ok(undefined);
  }

  private async mergeIn(folder: string, branch: string): Promise<Result<void, WorkspaceFailure>> {
    const [, failure] = await this.git.run(folder, ['merge', '--no-ff', '--no-edit', branch]);
    if (!failure) return Ok(undefined);
    await this.git.run(folder, ['merge', '--abort']);
    return Fail(failure);
  }
}
