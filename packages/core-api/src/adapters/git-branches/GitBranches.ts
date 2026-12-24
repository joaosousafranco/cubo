import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { Fail, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { BaseUncommittedFailure } from '../../domain/models/BaseUncommittedFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type FileChange, Files } from '../../domain/models/Files';
import { MergeConflictFailure } from '../../domain/models/MergeConflictFailure';
import { NothingToMergeFailure } from '../../domain/models/NothingToMergeFailure';
import type { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import type { Branches, MergeFailure, MergeOutcome } from '../../domain/ports/Branches';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { GitCommand } from '../git-command/GitCommand';
import { GitFailure } from '../git-command/GitFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeIgnoreFile } from '../office-ignore-file/OfficeIgnoreFile';

/** Who the office commits as, for what the repository and the user did not set. */
const OFFICE_IDENTITY = [
  ['user.name', 'Cubo'],
  ['user.email', 'office@localhost'],
] as const;

/** The code git merge-tree exits with when the merge conflicts; any other failure means it could not tell. */
const MERGE_TREE_CONFLICTS = 1;

/** Who the throw-away commit of a squash check is by; it is never kept on any branch. */
const SQUASH_AUTHOR = OFFICE_IDENTITY.flatMap(([key, value]) => ['-c', `${key}=${value}`]);

/**
 * Where the office keeps its scratch in a checkout: attachments and agents' scripts. A new file there never goes into the
 * user's branch, even where no ignore file hides it; a file the repository tracks there is project work like the rest.
 * No pathspec names these folders: git refuses to add a path its ignore rules hide when the command names it.
 */
const OFFICE_SCRATCH = ['.cubo/attachments/', '.cubo/scripts/', '.cubo/proposals/'];

/** Task branches through git: merged without touching uncommitted work, followed after a fetch, or deleted. */
@Injectable()
export class GitBranches implements Branches {
  constructor(
    private readonly git: GitCommand,
    private readonly files: Files,
    private readonly ignoreFile: OfficeIgnoreFile,
  ) {}

  async merge(
    repository: string,
    branch: string,
    base: string | undefined,
  ): Promise<Result<MergeOutcome, MergeFailure>> {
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
      if (dirty?.trim()) return Fail(new BaseUncommittedFailure(target));
      return this.mergeIn(repository, branch, target);
    }
    // The base is not checked out here: it is merged in a checkout of its own, so nothing here moves.
    const folder = await mkdtemp(join(tmpdir(), 'office-merge-'));
    const checkout = join(folder, 'base');
    const [, addFailure] = await this.git.run(repository, ['worktree', 'add', checkout, target]);
    if (addFailure) {
      await rm(folder, { recursive: true, force: true });
      return Fail(addFailure);
    }
    const merged = await this.mergeIn(checkout, branch, target);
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
   * A branch that changes nothing makes an empty squash, which git cherry pairs with any empty commit: it is never in.
   */
  private async squashedInto(repository: string, branch: string, into: string): Promise<boolean> {
    const [start, unrelated] = await this.git.run(repository, ['merge-base', into, branch]);
    if (unrelated || (await this.sameTree(repository, start.trim(), branch))) return false;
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

  /** The files nobody committed, once an old ignore file of only `*` no longer hides the apps among them. */
  async uncommitted(folder: string): Promise<Result<readonly string[], WorkspaceFailure>> {
    await this.ignoreFile.replaceOld(folder);
    const [changes, failure] = await this.changes(folder);
    if (failure) return Fail(failure);
    return Ok(changes.filter((change) => !this.isScratch(change)).map((change) => change.path));
  }

  /**
   * Stages every change and commits it. Scratch the ignore rules let through is taken back out; when anything fails, the
   * index file is put back byte for byte, so what the agent had staged, and only that, stays staged, intent-to-add and
   * skip-worktree entries included. An index with unmerged files is refused before anything is touched; a merge whose
   * conflicts are all resolved and staged is finished as a merge commit.
   */
  async commitAll(folder: string, message: string): Promise<Result<void, WorkspaceFailure>> {
    // An old ignore file of only `*` would leave the apps out of the commit.
    await this.ignoreFile.replaceOld(folder);
    const [changes, statusFailure] = await this.changes(folder);
    if (statusFailure) return Fail(statusFailure);
    // git write-tree refuses an index with unmerged files: a merge left half done is never committed over.
    const [, unmerged] = await this.git.run(folder, ['write-tree']);
    if (unmerged) return Fail(unmerged);
    const [indexPath, pathFailure] = await this.git.run(folder, [
      'rev-parse',
      '--git-path',
      'index',
    ]);
    if (pathFailure) return Fail(pathFailure);
    const index = resolve(folder, indexPath.trim());
    // A repository with nothing staged yet may have no index at all: putting it back is removing it.
    const saved = await readFile(index).catch(() => undefined);
    const scratch = changes.filter((change) => this.isScratch(change)).map((change) => change.path);
    const committed = await this.stageAndCommit(folder, message, scratch);
    if (committed) await (saved ? writeFile(index, saved) : rm(index, { force: true }));
    return committed ? Fail(committed) : Ok(undefined);
  }

  /** Stages everything, takes the scratch back out, and commits: the first step git refuses stops the rest. */
  private async stageAndCommit(
    folder: string,
    message: string,
    scratch: readonly string[],
  ): Promise<WorkspaceFailure | undefined> {
    const [, addFailure] = await this.git.run(folder, ['add', '--all']);
    if (addFailure) return addFailure;
    if (scratch.length > 0) {
      // The paths go on standard input: as many as an agent leaves would not fit on a command line on Windows.
      const [, resetFailure] = await this.git.runWithInput(
        folder,
        ['reset', '-q', '--pathspec-from-file=-', '--pathspec-file-nul'],
        scratch.map((path) => `:(literal)${path}\0`).join(''),
      );
      if (resetFailure) return resetFailure;
    }
    const identity = await this.identity(folder);
    const [, commitFailure] = await this.git.run(folder, [
      ...identity,
      'commit',
      '--quiet',
      '-m',
      message,
    ]);
    return commitFailure;
  }

  /** Every change in the checkout, untracked files one by one; what the ignore rules hide is not there. */
  private async changes(folder: string): Promise<Result<readonly FileChange[], WorkspaceFailure>> {
    const [output, failure] = await this.git.run(folder, [
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=all',
    ]);
    if (failure) return Fail(failure);
    return Ok(this.files.parseStatus(output));
  }

  /** A new file in the office's scratch: one the repository does not track. */
  private isScratch(change: FileChange): boolean {
    return (
      change.change === 'untracked' && OFFICE_SCRATCH.some((where) => change.path.startsWith(where))
    );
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
   * Merges the branch into the checkout here, once a merge would change something: a commit of its own, or changes
   * `target` lacks. A branch that would change nothing is already there when its own work reached `target` (merged,
   * rebased, cherry-picked or squashed by hand), and has nothing to merge otherwise.
   */
  private async mergeIn(
    folder: string,
    branch: string,
    target: string,
  ): Promise<Result<MergeOutcome, MergeFailure>> {
    const [ahead] = await this.git.run(folder, ['rev-list', '--count', `HEAD..${branch}`]);
    const behind = ahead?.trim() === '0';
    if (behind || (await this.changesNothing(folder, branch))) {
      if (!behind && (await this.noNetChange(folder, branch)))
        return Fail(new NothingToMergeFailure(branch, target));
      if ((await this.ownWorkIn(folder, branch)) || (await this.squashedOwnWork(folder, branch)))
        return Ok({ into: target, already: true });
      return Fail(new NothingToMergeFailure(branch, target));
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
   * Whether merging the branch would leave the checkout here as it is: the base took its changes some other way, by
   * cherry-pick (a host's "rebase and merge") or squashed (its "squash and merge"). Asked of the trees, not of the
   * commits: a base that took a copy and then reverted it lacks the changes again. A merge that conflicts would change
   * something. A git that cannot merge trees alone (older than 2.38) is asked of the commits instead.
   */
  private async changesNothing(folder: string, branch: string): Promise<boolean> {
    const [merged, failure] = await this.git.run(folder, [
      'merge-tree',
      '--write-tree',
      'HEAD',
      branch,
    ]);
    if (failure) {
      if (isFailure(GitFailure)(failure) && failure.exitCode === MERGE_TREE_CONFLICTS) return false;
      return (await this.noNetChange(folder, branch)) || (await this.everyChangeIn(folder, branch));
    }
    const [here] = await this.git.run(folder, ['rev-parse', 'HEAD^{tree}']);
    return merged.trim() === here?.trim();
  }

  /**
   * Whether every commit the branch has that the checkout here lacks has its changes here in another commit, as git
   * cherry tells: the base took them by cherry-pick. Unlike the trees, it cannot see a copy the base later reverted.
   */
  private async everyChangeIn(folder: string, branch: string): Promise<boolean> {
    const [cherry] = await this.git.run(folder, ['cherry', 'HEAD', branch]);
    const lines = (cherry ?? '').split('\n').filter(Boolean);
    return lines.length > 0 && lines.every((line) => line.startsWith('- '));
  }

  /**
   * Whether the branch, with commits the checkout here lacks, changes nothing from where it forks from it: it undid its
   * own work, or made only empty commits. git cherry pairs such commits with any empty commit, but nothing was delivered.
   */
  private async noNetChange(folder: string, branch: string): Promise<boolean> {
    const [start, unrelated] = await this.git.run(folder, ['merge-base', 'HEAD', branch]);
    return !unrelated && (await this.sameTree(folder, start.trim(), branch));
  }

  /** Whether two commits hold the same files. */
  private async sameTree(folder: string, one: string, other: string): Promise<boolean> {
    const [trees] = await this.git.run(folder, ['rev-parse', `${one}^{tree}`, `${other}^{tree}`]);
    const [first, second] = (trees ?? '').trim().split('\n');
    return first === second;
  }

  /**
   * Whether the branch made a commit of its own and the checkout here took all its changes as one commit, squashed. A
   * branch whose only commits it picked from elsewhere has no work of its own to squash.
   */
  private async squashedOwnWork(folder: string, branch: string): Promise<boolean> {
    const own = (await this.ownCommits(folder, branch)).some(({ copyCounts }) => copyCounts);
    return own && (await this.squashedInto(folder, branch, 'HEAD'));
  }

  /**
   * Whether work made on the branch reached the checkout here: one of its own commits is there, or a copy of a commit or
   * amend made on it with the same changes (rebased or cherry-picked in). A commit the branch cherry-picked counts only
   * when that very commit is there: its changes came from somewhere else, so a copy of them, such as the base's own fix
   * picked onto the branch and dropped by a rebase, is not work the task delivered. A branch that only moved onto the
   * base, by a fast-forward, a reset or a rebase with nothing of its own, has none.
   */
  private async ownWorkIn(folder: string, branch: string): Promise<boolean> {
    for (const { commit, copyCounts } of await this.ownCommits(folder, branch)) {
      const [, notThere] = await this.git.run(folder, [
        'merge-base',
        '--is-ancestor',
        commit,
        'HEAD',
      ]);
      if (!notThere) return true;
      if (!copyCounts) continue;
      // Every commit of the branch that the checkout here lacks, `-` before one whose changes it has in another commit.
      const [cherry] = await this.git.run(folder, ['cherry', 'HEAD', commit]);
      if (cherry?.split('\n').includes(`- ${commit}`)) return true;
    }
    return false;
  }

  /**
   * The commits made on the branch, from its reflog: the entries git writes for a commit, an amend, a merge or a
   * cherry-pick. Only a commit or an amend is the task's own change, so only for those does a copy count. A fast-forward,
   * a reset or a rebase moves the branch without one. A branch's reflog begins when the branch is made, so it holds only
   * the task's commits. Without a reflog (expired, or turned off) there are none.
   */
  private async ownCommits(
    folder: string,
    branch: string,
  ): Promise<readonly { commit: string; copyCounts: boolean }[]> {
    const [log] = await this.git.run(folder, [
      'reflog',
      'show',
      '--format=%H %gs',
      `refs/heads/${branch}`,
      '--',
    ]);
    const made = new Map<string, boolean>();
    for (const line of (log ?? '').split('\n')) {
      const entry = /^([0-9a-f]+) (commit|cherry-pick)( \([^)]*\))?: /.exec(line);
      if (entry && !made.has(entry[1]!))
        made.set(entry[1]!, /^commit( \(amend\))?$/.test(`${entry[2]}${entry[3] ?? ''}`));
    }
    return [...made].map(([commit, copyCounts]) => ({ commit, copyCounts }));
  }
}
