import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type FileChange,
  type FileContent,
  Files,
  MAX_READ_BYTES,
  type TaskArtifact,
} from '../../domain/models/Files';
import type { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import type { CommitPath, GitChanges } from '../../domain/ports/GitChanges';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { GitCommand } from '../git-command/GitCommand';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeIgnoreFile } from '../office-ignore-file/OfficeIgnoreFile';

/** A workspace's changes as git sees them. */
@Injectable()
export class GitChangesReader implements GitChanges {
  constructor(
    private readonly git: GitCommand,
    private readonly files: Files,
    private readonly ignoreFile: OfficeIgnoreFile,
  ) {}

  async status(root: string): Promise<Result<readonly FileChange[], WorkspaceFailure>> {
    const [output, failure] = await this.git.run(root, [
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=all',
    ]);
    return failure ? Fail(failure) : Ok(this.files.parseStatus(output));
  }

  original(root: string, path: string): Promise<Result<FileContent | undefined, WorkspaceFailure>> {
    return this.contentAt(root, 'HEAD', path);
  }

  async atBase(
    root: string,
    baseBranch: string | undefined,
    path: string,
  ): Promise<Result<FileContent | undefined, WorkspaceFailure>> {
    const [base, failure] = await this.git.run(root, ['merge-base', 'HEAD', baseBranch ?? 'HEAD']);
    if (failure) return Fail(failure);
    return this.contentAt(root, base.trim(), path);
  }

  async sinceBase(
    root: string,
    baseBranch: string | undefined,
    head?: string,
  ): Promise<Result<readonly TaskArtifact[], WorkspaceFailure>> {
    // The checkout's own files are listed: an old ignore file of only `*` would hide the apps among them.
    if (!head) await this.ignoreFile.replaceOld(root);
    const [base, baseFailure] = await this.git.run(root, [
      'merge-base',
      head ?? 'HEAD',
      baseBranch ?? 'HEAD',
    ]);
    if (baseFailure) return Fail(baseFailure);
    const range = head ? [base.trim(), head] : [base.trim()];
    const [diff, diffFailure] = await this.git.run(root, [
      'diff',
      '--name-status',
      '-z',
      '-M',
      ...range,
      '--',
    ]);
    if (diffFailure) return Fail(diffFailure);
    if (head) return Ok(this.files.parseNameStatus(diff));
    const [untracked, untrackedFailure] = await this.git.run(root, [
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z',
    ]);
    if (untrackedFailure) return Fail(untrackedFailure);
    const fresh = untracked
      .split('\0')
      .filter((path) => path.length > 0)
      .map((path): TaskArtifact => ({ path, change: 'new' }));
    return Ok([...this.files.parseNameStatus(diff), ...fresh]);
  }

  async commit(
    root: string,
    changes: readonly CommitPath[],
    message: string,
  ): Promise<Result<string, WorkspaceFailure>> {
    // The paths go in on standard input, NUL apart: no limit of a command line, and none of them is read as an option.
    const staged = changes.map(({ path }) => `${path}\0`).join('');
    // A rename is staged already, its old path gone from the index: git cannot add it, only commit it.
    const committed = changes.flatMap(({ path, from }) => (from ? [path, from] : [path]));
    const input = committed.map((path) => `${path}\0`).join('');
    const pathspecs = ['--literal-pathspecs'];
    const fromInput = ['--pathspec-from-file=-', '--pathspec-file-nul'];
    const [, addFailure] = await this.git.runWithInput(
      root,
      [...pathspecs, 'add', '-A', ...fromInput],
      staged,
    );
    if (addFailure) return Fail(addFailure);
    const [, commitFailure] = await this.git.runWithInput(
      root,
      [...pathspecs, 'commit', '-m', message, ...fromInput],
      input,
    );
    if (commitFailure) return Fail(commitFailure);
    const [hash, hashFailure] = await this.git.run(root, ['rev-parse', '--short', 'HEAD']);
    return hashFailure ? Fail(hashFailure) : Ok(hash.trim());
  }

  private async contentAt(
    root: string,
    revision: string,
    path: string,
  ): Promise<Result<FileContent | undefined, WorkspaceFailure>> {
    const [listed, listFailure] = await this.git.run(root, ['ls-tree', '-l', revision, '--', path]);
    if (listFailure) return Fail(listFailure);
    // "<mode> blob <hash> <size>\t<path>": nothing when the revision has no such file.
    const size = Number(listed.split('\t')[0]?.trim().split(/\s+/)[3]);
    if (!listed.trim() || Number.isNaN(size)) return Ok(undefined);
    if (size > MAX_READ_BYTES) return Ok(this.files.contentOf(new Uint8Array(), size));
    const [shown, showFailure] = await this.git.runBytes(root, [
      'cat-file',
      '-p',
      `${revision}:${path}`,
    ]);
    if (showFailure) return Fail(showFailure);
    return Ok(this.files.contentOf(new Uint8Array(shown), size));
  }
}
