import { existsSync } from 'node:fs';
import { access, constants, lstat, mkdir, rmdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderAccess } from '@cubo/contract/kernel/FolderAccess';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessRefusalCheck } from '../../domain/models/AccessRefusalCheck';

import { type AccessRefusal, FolderAccessFailure } from '../../domain/models/FolderAccessFailure';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import type { Worktree } from '../../domain/models/Worktree';
import type { Worktrees } from '../../domain/ports/Worktrees';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { GitCommand } from '../git-command/GitCommand';

/** What a new worktree's `.cubo/.gitignore` keeps out: the office's scratch, and the ignore file itself. */
const OFFICE_SCRATCH = 'attachments/\nscripts/\n.gitignore\n';

/** Worktrees next to the repository, in `<repo>.worktrees/<slug>`, each on its own branch. */
@Injectable()
export class GitWorktrees implements Worktrees {
  protected readonly platform: NodeJS.Platform = process.platform;

  constructor(
    private readonly git: GitCommand,
    private readonly errors: FileSystemErrors,
    private readonly accessRefusalCheck: AccessRefusalCheck,
    private readonly folderAccess: FolderAccess,
  ) {}

  async create(
    repository: string,
    name: { readonly slug: string; readonly branch: string },
    baseBranch: string | undefined,
  ): Promise<Result<Worktree, WorkspaceFailure | FolderAccessFailure>> {
    const root = resolve(repository);
    const folder = this.worktreesFolder(root);
    const path = join(folder, name.slug);
    if (existsSync(path))
      return Fail(new WorkspaceFailure(`A worktree already exists at ${path}.`));
    const refused = await this.refusedAt(folder);
    if (refused) return Fail(refused);
    // The commit it starts from is recorded, so a merge can later tell a branch merged by hand from one with no work.
    const from = baseBranch ?? 'HEAD';
    const [start, startFailure] = await this.git.run(root, [
      'rev-parse',
      '--verify',
      `${from}^{commit}`,
    ]);
    if (startFailure) return Fail(startFailure);
    const commit = start.trim();
    const [, failure] = await this.git.run(root, [
      'worktree',
      'add',
      '-b',
      name.branch,
      path,
      commit,
    ]);
    if (failure) return Fail(failure);
    await this.ignoreOfficeFolder(path);
    return Ok({ repository: root, path, branch: name.branch, start: commit });
  }

  /**
   * The office keeps its scratch in the worktree's `.cubo` (attachments, agents' scripts): those folders are ignored, so
   * they never stop a task from finishing nor go into the branch. Apps there are project work and stay in. An ignore file
   * the repository has there stays as it is.
   */
  private async ignoreOfficeFolder(path: string): Promise<void> {
    const office = join(path, '.cubo');
    // A .cubo the repository keeps as a link leads out of the worktree: nothing is written through it.
    await mkdir(office, { recursive: true })
      .then(() => lstat(office))
      .then((entry) =>
        entry.isDirectory()
          ? writeFile(join(office, '.gitignore'), OFFICE_SCRATCH, { flag: 'wx' })
          : undefined,
      )
      .catch(() => undefined);
  }

  /**
   * Whether the person's account may not write where the worktrees go: in their folder, or beside the repository to make
   * it; git would fail on it with a message of its own.
   */
  private async refusedAt(folder: string): Promise<FolderAccessFailure | undefined> {
    const where = existsSync(folder) ? folder : dirname(folder);
    const code = await access(where, constants.W_OK).then(
      () => '',
      (error: unknown) => this.errors.codeOf(error),
    );
    if (!this.accessRefusalCheck.isAccessRefused(code)) return undefined;
    const system = this.folderAccess.accessSystemOf(this.platform);
    // A folder of worktrees that is a link gets no fix: the command would hand over whatever it leads to.
    const linked = where === folder && (await lstat(folder)).isSymbolicLink();
    const fix = linked ? undefined : this.folderAccess.makeFolderFixFor(system, folder);
    const refusal: AccessRefusal = {
      path: '',
      at: where,
      operation: where === folder ? 'write' : 'create',
      code,
    };
    return new FolderAccessFailure(where, [refusal], system, {
      need: 'write',
      ...(fix ? { fix } : {}),
    });
  }

  async remove(worktree: Worktree): Promise<Result<void, WorkspaceFailure>> {
    const [, failure] = await this.git.run(worktree.repository, [
      'worktree',
      'remove',
      worktree.path,
    ]);
    return failure ? Fail(failure) : Ok(undefined);
  }

  async tidy(repository: string): Promise<void> {
    const root = resolve(repository);
    await this.git.run(root, ['worktree', 'prune']);
    // rmdir only takes an empty folder: one still holding a worktree stays, and so does its work.
    await rmdir(this.worktreesFolder(root)).catch(() => undefined);
  }

  /** Where a repository's worktrees go: `<repo>.worktrees`, beside it. */
  private worktreesFolder(root: string): string {
    return join(dirname(root), `${basename(root)}.worktrees`);
  }
}
