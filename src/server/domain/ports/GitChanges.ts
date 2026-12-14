import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { FileChange, FileContent, TaskArtifact } from '../models/files/Files';
import type { WorkspaceFailure } from '../models/workspace/WorkspaceFailure';

/** What git knows of a workspace's changes. */
export type GitChanges = {
  /** Files that differ from the last commit, and files git does not track yet. */
  status(root: string): Promise<Result<readonly FileChange[], WorkspaceFailure>>;
  /** A file as the last commit has it; undefined when the commit has no such file. */
  original(root: string, path: string): Promise<Result<FileContent | undefined, WorkspaceFailure>>;
  /** A file as it was where the workspace left its base branch; undefined when it had no such file. */
  atBase(
    root: string,
    baseBranch: string | undefined,
    path: string,
  ): Promise<Result<FileContent | undefined, WorkspaceFailure>>;
  /**
   * What changed since the workspace left its base branch, committed or not, new files included; with `head`, what
   * that branch committed since it left the base, read from the repository.
   */
  sinceBase(
    root: string,
    baseBranch: string | undefined,
    head?: string,
  ): Promise<Result<readonly TaskArtifact[], WorkspaceFailure>>;
};
