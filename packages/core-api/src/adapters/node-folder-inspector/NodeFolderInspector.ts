import { access, constants, realpath, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type AccessSystem, FolderAccess } from '@cubo/contract/kernel/FolderAccess';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessRefusalCheck } from '../../domain/models/AccessRefusalCheck';
import type { FloorGit } from '../../domain/models/Worktree';
import type { FolderAccessLevel, FolderInspector } from '../../domain/ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { GitCommand } from '../git-command/GitCommand';

@Injectable()
export class NodeFolderInspector implements FolderInspector {
  protected readonly platform: NodeJS.Platform = process.platform;

  constructor(
    private readonly git: GitCommand,
    private readonly errors: FileSystemErrors,
    private readonly accessRefusalCheck: AccessRefusalCheck,
    private readonly folderAccess: FolderAccess,
  ) {}

  get system(): AccessSystem {
    return this.folderAccess.accessSystemOf(this.platform);
  }

  /** Whether the folder is there, and whether the person's account may open it (list and enter) and write in it. */
  async access(path: string): Promise<FolderAccessLevel> {
    const info = await stat(path).then(
      (found) => (found.isDirectory() ? 'folder' : 'missing'),
      // A folder inside one the account may not enter cannot even be looked at.
      (error: unknown) =>
        this.accessRefusalCheck.isAccessRefused(this.errors.codeOf(error))
          ? 'unreadable'
          : 'missing',
    );
    if (info !== 'folder') return info;
    if (!(await this.allows(path, constants.R_OK | constants.X_OK))) return 'unreadable';
    return (await this.allows(path, constants.W_OK)) ? 'full' : 'readOnly';
  }

  /** A git floor is the top of a repository; a folder inside one is not, so its tasks share it. */
  async repository(path: string): Promise<FloorGit | undefined> {
    const folder = resolve(path);
    const [top] = await this.git.run(folder, ['rev-parse', '--show-toplevel']);
    if (top === undefined || !(await this.samePlace(top.trim(), folder))) return undefined;
    const [branch] = await this.git.run(folder, ['rev-parse', '--abbrev-ref', 'HEAD']);
    const current = branch?.trim();
    return current && current !== 'HEAD' ? { baseBranch: current } : {};
  }

  private allows(path: string, mode: number): Promise<boolean> {
    return access(path, mode).then(
      () => true,
      () => false,
    );
  }

  /**
   * Git prints the top folder with its links resolved and forward slashes, so compare where both really are. Without
   * regard to case: Windows and macOS folders ignore it, and a repository's top differing from the folder only by case
   * does not happen.
   */
  private async samePlace(a: string, b: string): Promise<boolean> {
    const [first, second] = await Promise.all([a, b].map((path) => realpath(resolve(path))));
    return first!.toLowerCase() === second!.toLowerCase();
  }
}
