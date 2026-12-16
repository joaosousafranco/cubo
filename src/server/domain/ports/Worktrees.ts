import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { FolderAccessFailure } from '../models/workspace/FolderAccessFailure';
import type { WorkspaceFailure } from '../models/workspace/WorkspaceFailure';
import type { Worktree } from '../models/workspace/Worktree';

/** Git worktrees: every task on a git floor works in its own, next to the repository. */
export type Worktrees = {
  /**
   * A worktree on a new branch, from the base branch (or the repository's HEAD); refused with what to fix when the
   * person's account may not write where the worktrees go.
   */
  create(
    repository: string,
    name: { readonly slug: string; readonly branch: string },
    baseBranch: string | undefined,
  ): Promise<Result<Worktree, WorkspaceFailure | FolderAccessFailure>>;
  /** Removes the worktree's folder; the branch stays. Git refuses a worktree with changes nobody committed. */
  remove(worktree: Worktree): Promise<Result<void, WorkspaceFailure>>;
  /**
   * Once a floor closes: git forgets worktrees whose folders are gone, and the folder of worktrees next to the repository
   * goes once it is empty. A worktree with changes nobody committed stays.
   */
  tidy(repository: string): Promise<void>;
};
