import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { TaskPlace } from '../../domain/models/TaskPlace';
import type { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import type { Checkpoints } from '../../domain/ports/Checkpoints';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ContentCheckpoints } from '../content-checkpoints/ContentCheckpoints';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { GitCheckpoints } from '../git-checkpoints/GitCheckpoints';

/**
 * Checkpoints by where the task works: git's own for a repository or one of its worktrees (which honour what the project
 * ignores), and the content store for a folder without git, so a floor without git never needs the git program.
 */
@Injectable()
export class FolderCheckpoints implements Checkpoints {
  constructor(
    private readonly git: GitCheckpoints,
    private readonly content: ContentCheckpoints,
  ) {}

  take(place: TaskPlace, folder: string, label: string): Promise<Result<void, WorkspaceFailure>> {
    return this.for(folder).take(place, folder, label);
  }

  changed(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<readonly string[], WorkspaceFailure>> {
    return this.for(folder).changed(place, folder, label);
  }

  restore(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<void, WorkspaceFailure>> {
    return this.for(folder).restore(place, folder, label);
  }

  async drop(place: TaskPlace): Promise<void> {
    await this.git.drop(place);
    await this.content.drop(place);
  }

  /** A repository has a `.git` folder at its top, and a worktree a `.git` file. */
  private for(folder: string): Checkpoints {
    return existsSync(join(folder, '.git')) ? this.git : this.content;
  }
}
