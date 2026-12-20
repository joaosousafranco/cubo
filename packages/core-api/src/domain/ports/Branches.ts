import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { WorkspaceFailure } from '../models/WorkspaceFailure';

/** A task's branch once its work is reviewed: merged into its base, followed until it gets there, or deleted. */
export abstract class Branches {
  /**
   * Merges the branch into the base (the repository's current branch when left out), or leaves both as they were. A
   * branch that brings nothing the base does not have yet fails: nothing was merged.
   */
  abstract merge(
    repository: string,
    branch: string,
    base: string | undefined,
  ): Promise<Result<void, WorkspaceFailure>>;
  /** Whether the branch reached the base, here or where the base is pushed to, after a fetch. */
  abstract merged(repository: string, branch: string, base: string | undefined): Promise<boolean>;
  /** The files nobody committed in a checkout (a task's worktree), untracked ones included. */
  abstract uncommitted(folder: string): Promise<Result<readonly string[], WorkspaceFailure>>;
  /** Commits every change in a checkout, untracked files included, with the message; fails when there is nothing. */
  abstract commitAll(folder: string, message: string): Promise<Result<void, WorkspaceFailure>>;
  /** Deletes the branch, merged or not. */
  abstract remove(repository: string, branch: string): Promise<Result<void, WorkspaceFailure>>;
}
