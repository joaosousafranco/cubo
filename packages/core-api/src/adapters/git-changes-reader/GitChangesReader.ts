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
import type { GitChanges } from '../../domain/ports/GitChanges';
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
