/** A git floor: the branch its tasks' worktrees start from, when the repository was on one. */
export type FloorGit = { readonly baseBranch?: string };

/** A task's own checkout of a git floor, on a branch of its own. */
export type Worktree = { readonly repository: string; readonly path: string; readonly branch: string };

const MAX_SLUG = 24;

/** Lowercase letters and digits joined by dashes, accents dropped: a safe folder and branch name. */
export function slug(text: string): string {
  const plain = text
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG)
    .replace(/-+$/, '');
  return plain || 'task';
}

/**
 * Where a task's worktree goes and its branch: the person's name and the end of the task's id, since a person's parallel
 * tasks share their name.
 */
export function worktreeName(personName: string, taskId: string): { readonly slug: string; readonly branch: string } {
  const id = taskId
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(-6)
    .toLowerCase();
  const name = `${slug(personName)}-${id || 'task'}`;
  return { slug: name, branch: `office/${name}` };
}
