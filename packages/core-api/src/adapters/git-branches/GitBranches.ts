import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Files } from '../../domain/models/Files';
import { MergeConflictFailure } from '../../domain/models/MergeConflictFailure';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import type { Branches, MergeOutcome } from '../../domain/ports/Branches';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { GitCommand } from '../git-command/GitCommand';

/** Who the office commits as, for what the repository and the user did not set. */
const OFFICE_IDENTITY = [
  ['user.name', 'Cubo'],
  ['user.email', 'office@localhost'],
] as const;

/** Who the throw-away commit of a squash check is by; it is never kept on any branch. */
const SQUASH_AUTHOR = OFFICE_IDENTITY.flatMap(([key, value]) => ['-c', `${key}=${value}`]);

/**
 * Every path of a checkout but the office's scratch in `.cubo` (attachments, agents' scripts), which never goes into the
 * user's branch. Apps and any file the repository keeps under `.cubo` are project work, listed and committed like the rest.
 */
const OUTSIDE_OFFICE = ['--', '.', ':(exclude).cubo/attachments', ':(exclude).cubo/scripts'];

/** Task branches through git: merged without touching uncommitted work, followed after a fetch, or deleted. */
@Injectable()
export class GitBranches implements Branches {
  constructor(
    private readonly git: GitCommand,
    private readonly files: Files,
  ) {}

  async merge(
    repository: string,
    branch: string,
    base: string | undefined,
    start?: string,
  ): Promise<Result<MergeOutcome, WorkspaceFailure | MergeConflictFailure>> {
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
      return this.mergeIn(repository, branch, target, start);
    }
    // The base is not checked out here: it is merged in a checkout of its own, so nothing here moves.
    const folder = await mkdtemp(join(tmpdir(), 'office-merge-'));
    const checkout = join(folder, 'base');
    const [, addFailure] = await this.git.run(repository, ['worktree', 'add', checkout, target]);
    if (addFailure) {
      await rm(folder, { recursive: true, force: true });
      return Fail(addFailure);
    }
    const merged = await this.mergeIn(checkout, branch, target, start);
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

  async uncommitted(folder: string): Promise<Result<readonly string[], WorkspaceFailure>> {
    const [output, failure] = await this.git.run(folder, [
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=all',
      ...OUTSIDE_OFFICE,
    ]);
    if (failure) return Fail(failure);
    return Ok(this.files.parseStatus(output).map((change) => change.path));
  }

  async commitAll(folder: string, message: string): Promise<Result<void, WorkspaceFailure>> {
    const [, addFailure] = await this.git.run(folder, ['add', '--all', ...OUTSIDE_OFFICE]);
    if (addFailure) return Fail(addFailure);
    const [, commitFailure] = await this.git.run(folder, [
      ...(await this.identity(folder)),
      'commit',
      '--quiet',
      '-m',
      message,
    ]);
    return commitFailure ? Fail(commitFailure) : Ok(undefined);
  }

  /** The office's name or email for a commit, each only where the repository and the user set none. */
  private async identity(folder: string): Promise<string[]> {
    const args: string[] = [];
    for (const [key, value] of OFFICE_IDENTITY) {
      const [set] = await this.git.run(folder, ['config', key]);
      if (!set?.trim()) args.push('-c', `${key}=${value}`);
    }
    return args;
  }

  async remove(repository: string, branch: string): Promise<Result<void, WorkspaceFailure>> {
    const [, failure] = await this.git.run(repository, ['branch', '-D', branch]);
    return failure ? Fail(failure) : Ok(undefined);
  }

  /**
   * Merges the branch into the checkout here, once it brings something `target` does not have yet. A branch already in
   * `target` that has commits since `start` was merged by hand: it is already there, and nothing is merged.
   */
  private async mergeIn(
    folder: string,
    branch: string,
    target: string,
    start: string | undefined,
  ): Promise<Result<MergeOutcome, WorkspaceFailure | MergeConflictFailure>> {
    const [ahead] = await this.git.run(folder, ['rev-list', '--count', `HEAD..${branch}`]);
    if (ahead?.trim() === '0') {
      if (await this.hasCommitsSince(folder, branch, start))
        return Ok({ into: target, already: true });
      return Fail(
        new WorkspaceFailure(
          `${branch} brings nothing ${target} does not have yet: there is nothing to merge.`,
        ),
      );
    }
    const [, failure] = await this.git.run(folder, ['merge', '--no-ff', '--no-edit', branch]);
    if (!failure) return Ok({ into: target, already: false });
    // The files that conflict are read before the merge is undone, which forgets them.
    const [unmerged] = await this.git.run(folder, ['diff', '--name-only', '--diff-filter=U', '-z']);
    await this.git.run(folder, ['merge', '--abort']);
    const files = unmerged ? unmerged.split('\0').filter(Boolean) : [];
    return Fail(files.length > 0 ? new MergeConflictFailure(target, files) : failure);
  }

  /**
   * Whether the branch has commits of its own since the commit it started from: the task's, or for a task made before the
   * office kept it, the one the branch's reflog says it was created from. Without that commit git cannot tell: once the
   * branch is in the base, the merge base is the branch's own tip, so a branch with work and one without look alike.
   */
  private async hasCommitsSince(
    folder: string,
    branch: string,
    start: string | undefined,
  ): Promise<boolean> {
    const from = start ?? (await this.createdFrom(folder, branch));
    if (!from) return false;
    const [since] = await this.git.run(folder, ['rev-list', '--count', `${from}..${branch}`]);
    return Number(since?.trim() ?? '0') > 0;
  }

  /** The commit the branch was created at, from the oldest "Created from" entry of its reflog, when git kept one. */
  private async createdFrom(folder: string, branch: string): Promise<string | undefined> {
    const [log] = await this.git.run(folder, [
      'reflog',
      'show',
      '--format=%H %gs',
      `refs/heads/${branch}`,
      '--',
    ]);
    if (!log) return undefined;
    const created = log
      .split('\n')
      .filter((line) => line.includes(' branch: Created from '))
      .at(-1);
    return created?.split(' ')[0];
  }
}
