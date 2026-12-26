import { realpath } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { ProgramEnvironmentVariables } from '../../domain/models/ProgramEnvironment';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TrustedToolFolders } from '../../domain/models/TrustedToolFolders';
import type { ToolPathTrust } from '../../domain/ports/ToolPathTrust';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../repositories/floors-repository/FloorsRepository';

/**
 * Resolves the program's links, and its folders', on disk, then asks {@link TrustedToolFolders}. A path that cannot be
 * resolved, or floors that cannot be listed, are not trusted.
 */
@Injectable()
export class NodeToolPathTrust implements ToolPathTrust {
  protected readonly platform: NodeJS.Platform = process.platform;
  protected readonly env: ProgramEnvironmentVariables = process.env;

  constructor(
    private readonly folders: TrustedToolFolders,
    private readonly data: OfficeDataFolder,
    private readonly floors: FloorsRepository,
  ) {}

  async trusts(path: string): Promise<boolean> {
    const real = await this.resolved(path);
    if (!real) return false;
    const [floors, failure] = await this.floors.list();
    if (failure) return false;
    const office = await this.existing([
      this.data.root,
      ...floors.flatMap((floor) => [floor.path, this.worktreesOf(floor.path)]),
    ]);
    const trusted = await this.existing(this.folders.roots(this.platform, this.env));
    return this.folders.trusts(this.platform, real, trusted, office);
  }

  /** Where a git floor's task worktrees go, beside it (`<folder>.worktrees`, as `GitWorktrees` names it). */
  private worktreesOf(floor: string): string {
    return join(dirname(floor), `${basename(floor)}.worktrees`);
  }

  private async resolved(path: string): Promise<string | undefined> {
    return realpath(path).catch(() => undefined);
  }

  /** Each folder as written and with its links resolved (`/bin` is `/usr/bin` on many Linux systems). */
  private async existing(folders: readonly string[]): Promise<readonly string[]> {
    const real = await Promise.all(folders.map((folder) => this.resolved(folder)));
    return [...folders, ...real.filter((folder): folder is string => folder !== undefined)];
  }
}
