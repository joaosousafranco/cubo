import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { WorkspaceFailure } from '../models/WorkspaceFailure';

/** A task's branch once its work is reviewed: merged into its base, followed until it gets there, or deleted. */
export abstract class Branches {
  /** Merges the branch into the base (the repository's current branch when left out), or leaves both as they were. */
  abstract merge(
    repository: string,
    branch: string,
    base: string | undefined,
  ): Promise<Result<void, WorkspaceFailure>>;
  /** Whether the branch reached the base, here or where the base is pushed to, after a fetch. */
  abstract merged(repository: string, branch: string, base: string | undefined): Promise<boolean>;
  /** Deletes the branch, merged or not. */
  abstract remove(repository: string, branch: string): Promise<Result<void, WorkspaceFailure>>;
}
