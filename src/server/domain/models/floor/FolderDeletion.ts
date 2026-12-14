import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { FolderNotDeletableFailure } from './failures/FolderNotDeletableFailure';

/** A path to compare with others: forward slashes, no slash at the end, without regard to case. */
const normal = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** Whether `inner` is `outer` or a folder somewhere inside it. */
const within = (inner: string, outer: string) => inner === outer || inner.startsWith(`${outer}/`);

/** How many folders deep a path is: `/work` is one, `C:\work` one, `\\server\share\work` one past the share. */
function depth(path: string): number {
  const unc = path.startsWith('//');
  const segments = path.split('/').filter((segment) => segment.length > 0 && !/^[a-z]:$/.test(segment));
  return unc ? segments.length - 2 : segments.length;
}

/** Where a git floor's worktrees go, beside its folder. */
export function worktreesBeside(path: string): string {
  return `${path.replace(/[\\/]+$/, '')}.worktrees`;
}

/**
 * Whether the office may delete a floor's folder from disk: never a top-level folder or the root of a disk, never the
 * user's home or a folder holding it, never the office's own data or anything in or around it, and never one holding
 * another floor's folder.
 */
export function checkFolderDeletion(
  path: string,
  context: { readonly home: string; readonly officeData: string; readonly otherFloors: readonly string[] },
): Result<void, FolderNotDeletableFailure> {
  const folder = normal(path);
  const data = normal(context.officeData);
  if (depth(folder) < 2) return Fail(new FolderNotDeletableFailure('top'));
  if (within(normal(context.home), folder) || within(data, folder) || within(folder, data)) {
    return Fail(new FolderNotDeletableFailure('guarded'));
  }
  if (context.otherFloors.some((other) => within(normal(other), folder))) {
    return Fail(new FolderNotDeletableFailure('floor'));
  }
  return Ok(undefined);
}
