import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import {
  contentOf,
  type FileChange,
  type FileContent,
  MAX_READ_BYTES,
  parseNameStatus,
  parseStatus,
  type TaskArtifact,
} from '../../domain/models/files/Files';
import type { WorkspaceFailure } from '../../domain/models/workspace/WorkspaceFailure';
import type { GitChanges } from '../../domain/ports/GitChanges';
import { runGit, runGitBytes } from './GitCommand';

/** A workspace's changes as git sees them. */
export class GitChangesReader implements GitChanges {
  constructor(private readonly git = 'git') {}

  async status(root: string): Promise<Result<readonly FileChange[], WorkspaceFailure>> {
    const [output, failure] = await runGit(root, ['status', '--porcelain=v1', '-z', '--untracked-files=all'], this.git);
    return failure ? Fail(failure) : Ok(parseStatus(output));
  }

  original(root: string, path: string): Promise<Result<FileContent | undefined, WorkspaceFailure>> {
    return this.contentAt(root, 'HEAD', path);
  }

  async atBase(
    root: string,
    baseBranch: string | undefined,
    path: string,
  ): Promise<Result<FileContent | undefined, WorkspaceFailure>> {
    const [base, failure] = await runGit(root, ['merge-base', 'HEAD', baseBranch ?? 'HEAD'], this.git);
    if (failure) return Fail(failure);
    return this.contentAt(root, base.trim(), path);
  }

  async sinceBase(
    root: string,
    baseBranch: string | undefined,
    head?: string,
  ): Promise<Result<readonly TaskArtifact[], WorkspaceFailure>> {
    const [base, baseFailure] = await runGit(root, ['merge-base', head ?? 'HEAD', baseBranch ?? 'HEAD'], this.git);
    if (baseFailure) return Fail(baseFailure);
    const range = head ? [base.trim(), head] : [base.trim()];
    const [diff, diffFailure] = await runGit(root, ['diff', '--name-status', '-z', '-M', ...range, '--'], this.git);
    if (diffFailure) return Fail(diffFailure);
    if (head) return Ok(parseNameStatus(diff));
    const [untracked, untrackedFailure] = await runGit(
      root,
      ['ls-files', '--others', '--exclude-standard', '-z'],
      this.git,
    );
    if (untrackedFailure) return Fail(untrackedFailure);
    const fresh = untracked
      .split('\0')
      .filter((path) => path.length > 0)
      .map((path): TaskArtifact => ({ path, change: 'new' }));
    return Ok([...parseNameStatus(diff), ...fresh]);
  }

  private async contentAt(
    root: string,
    revision: string,
    path: string,
  ): Promise<Result<FileContent | undefined, WorkspaceFailure>> {
    const [listed, listFailure] = await runGit(root, ['ls-tree', '-l', revision, '--', path], this.git);
    if (listFailure) return Fail(listFailure);
    // "<mode> blob <hash> <size>\t<path>": nothing when the revision has no such file.
    const size = Number(listed.split('\t')[0]?.trim().split(/\s+/)[3]);
    if (!listed.trim() || Number.isNaN(size)) return Ok(undefined);
    if (size > MAX_READ_BYTES) return Ok(contentOf(new Uint8Array(), size));
    const [shown, showFailure] = await runGitBytes(root, ['cat-file', '-p', `${revision}:${path}`], this.git);
    if (showFailure) return Fail(showFailure);
    return Ok(contentOf(new Uint8Array(shown), size));
  }
}
