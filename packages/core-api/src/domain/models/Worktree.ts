/** A git floor: the branch its tasks' worktrees start from, when the repository was on one. */
export type FloorGit = { readonly baseBranch?: string };

/** A task's own checkout of a git floor, on a branch of its own. */
export type Worktree = {
  readonly repository: string;
  readonly path: string;
  readonly branch: string;
  /** The commit the worktree started from; left out for one made before the office recorded it. */
  readonly start?: string;
};
