import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { FileContent, TaskArtifact } from '../models/files/Files';
import type { FolderAccessFailure } from '../models/workspace/FolderAccessFailure';
import type { AcceptReport, ConflictPick, CopyTooLargeFailure, TaskCopy } from '../models/workspace/TaskCopy';
import type { WorkspaceFailure } from '../models/workspace/WorkspaceFailure';

/** How a copy is made: `leaveOut` copies what the office may read and leaves the rest out, for good. */
export type CopyOptions = { readonly leaveOut?: boolean };

/**
 * Task copies: on a floor without git, each task works in a copy of the floor's folder of its own, and the hashes of the
 * copy's files as it began are its base. Built from the file system alone: nothing to install.
 */
export type TaskCopies = {
  /**
   * Copies the folder for the task (cloned where the file system can, installed packages and build output linked) and
   * keeps its base; refused when the folder is larger than a copy takes, and when the office may not read some of its
   * paths (all of them listed) unless they are to be left out.
   */
  create(
    taskId: string,
    source: string,
    options?: CopyOptions,
  ): Promise<Result<TaskCopy, WorkspaceFailure | CopyTooLargeFailure | FolderAccessFailure>>;
  /** What the task added, changed and deleted in its copy since the base. */
  changes(copy: TaskCopy): Promise<Result<readonly TaskArtifact[], WorkspaceFailure>>;
  /** A file as the base had it; undefined when the base had no such file. */
  atBase(copy: TaskCopy, path: string): Promise<Result<FileContent | undefined, WorkspaceFailure>>;
  /**
   * Writes the task's changes to the floor: a file the floor kept as the base had it takes the task's version, one both
   * changed is merged line by line, and the user's picks settle the rest. While any file conflicts or is locked by another
   * program, nothing is written and the report lists them.
   */
  accept(
    copy: TaskCopy,
    picks: Readonly<Record<string, ConflictPick>>,
  ): Promise<Result<AcceptReport, WorkspaceFailure>>;
  /** Deletes the copy; the floor's linked folders stay. */
  remove(copy: TaskCopy): Promise<Result<void, WorkspaceFailure>>;
};
