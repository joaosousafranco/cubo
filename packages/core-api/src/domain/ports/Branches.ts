import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { BaseUncommittedFailure } from '../models/BaseUncommittedFailure';
import type { MergeConflictFailure } from '../models/MergeConflictFailure';
import type { NothingToMergeFailure } from '../models/NothingToMergeFailure';
import type { WorkspaceFailure } from '../models/WorkspaceFailure';

/** A merge that went through: `into` the branch it merged into, `already` when the branch was in it already. */
export type MergeOutcome = { readonly into: string; readonly already: boolean };

/** Why a merge did not happen: git's own refusal, a conflict, nothing to merge, or a base with uncommitted changes. */
export type MergeFailure =
  WorkspaceFailure | MergeConflictFailure | NothingToMergeFailure | BaseUncommittedFailure;

/** A task's branch once its work is reviewed: merged into its base, followed until it gets there, or deleted. */
export abstract class Branches {
  /**
   * Merges the branch into the base (the repository's current branch when left out), or leaves both as they were. A
   * branch whose merge would change nothing in the base fails as nothing to merge: nothing was merged. Unless work made
   * on the branch is in the base already, its own commits, copies of the ones made or amended on it (rebased,
   * cherry-picked), or all of them squashed into one: then the user merged it by hand, and it is `already` in the base.
   * A base that took a copy and reverted it lacks the work, and the branch is merged. A commit the branch only
   * cherry-picked counts when it is in the base itself, never by a copy: a fix picked from the base is not the task's
   * work. A branch that conflicts with the base fails naming the files, and a base checked out here with uncommitted
   * changes refuses the merge.
   */
  abstract merge(
    repository: string,
    branch: string,
    base: string | undefined,
  ): Promise<Result<MergeOutcome, MergeFailure>>;
  /** Whether the branch reached the base, here or where the base is pushed to, after a fetch. */
  abstract merged(repository: string, branch: string, base: string | undefined): Promise<boolean>;
  /** The files nobody committed in a checkout (a task's worktree), untracked ones included. */
  abstract uncommitted(folder: string): Promise<Result<readonly string[], WorkspaceFailure>>;
  /** Commits every change in a checkout, untracked files included, with the message; fails when there is nothing. */
  abstract commitAll(folder: string, message: string): Promise<Result<void, WorkspaceFailure>>;
  /** Deletes the branch, merged or not. */
  abstract remove(repository: string, branch: string): Promise<Result<void, WorkspaceFailure>>;
}
