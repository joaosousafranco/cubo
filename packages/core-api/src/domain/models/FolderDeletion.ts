import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { FolderNotDeletableFailure } from './FolderNotDeletableFailure';

/** Whether a floor's folder may be deleted, and the worktrees beside it. */
@Injectable()
export class FolderDeletion {
  /** A path to compare with others: forward slashes, no slash at the end, without regard to case. */
  private normal(path: string) {
    return path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  }

  /** Whether `inner` is `outer` or a folder somewhere inside it. */
  private within(inner: string, outer: string) {
    return inner === outer || inner.startsWith(`${outer}/`);
  }

  /** How many folders deep a path is: `/work` is one, `C:\work` one, `\\server\share\work` one past the share. */
  private depth(path: string): number {
    const unc = path.startsWith('//');
    const segments = path
      .split('/')
      .filter((segment) => segment.length > 0 && !/^[a-z]:$/.test(segment));
    return unc ? segments.length - 2 : segments.length;
  }

  /** Where a git floor's worktrees go, beside its folder. */
  worktreesBeside(path: string): string {
    return `${path.replace(/[\\/]+$/, '')}.worktrees`;
  }

  /**
   * Whether the office may delete a floor's folder from disk: never a top-level folder or the root of a disk, never the
   * user's home or a folder holding it, never the office's own data or anything in or around it, and never one holding
   * another floor's folder.
   */
  checkFolderDeletion(
    path: string,
    context: {
      readonly home: string;
      readonly officeData: string;
      readonly otherFloors: readonly string[];
    },
  ): Result<void, FolderNotDeletableFailure> {
    const folder = this.normal(path);
    const data = this.normal(context.officeData);
    if (this.depth(folder) < 2) return Fail(new FolderNotDeletableFailure('top'));
    if (
      this.within(this.normal(context.home), folder) ||
      this.within(data, folder) ||
      this.within(folder, data)
    ) {
      return Fail(new FolderNotDeletableFailure('guarded'));
    }
    if (context.otherFloors.some((other) => this.within(this.normal(other), folder))) {
      return Fail(new FolderNotDeletableFailure('floor'));
    }
    return Ok(undefined);
  }
}
