import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { FileChange, FileContent, TaskArtifact } from '../models/Files';
import type { WorkspaceFailure } from '../models/WorkspaceFailure';

/** A path to commit, and the old path when it is a rename or a copy. */
export type CommitPath = Pick<FileChange, 'path' | 'from'>;

/** What git knows of a workspace's changes. */
export abstract class GitChanges {
  /** Files that differ from the last commit, and files git does not track yet. */
  abstract status(root: string): Promise<Result<readonly FileChange[], WorkspaceFailure>>;
  /** A file as the last commit has it; undefined when the commit has no such file. */
  abstract original(
    root: string,
    path: string,
  ): Promise<Result<FileContent | undefined, WorkspaceFailure>>;
  /** A file as it was where the workspace left its base branch; undefined when it had no such file. */
  abstract atBase(
    root: string,
    baseBranch: string | undefined,
    path: string,
  ): Promise<Result<FileContent | undefined, WorkspaceFailure>>;
  /**
   * What changed since the workspace left its base branch, committed or not, new files included; with `head`, what
   * that branch committed since it left the base, read from the repository.
   */
  abstract sinceBase(
    root: string,
    baseBranch: string | undefined,
    head?: string,
  ): Promise<Result<readonly TaskArtifact[], WorkspaceFailure>>;
  /**
   * Commits only the given changes, their paths taken literally (a rename commits its old path too), and leaves every
   * other change as it was. Hooks run. Gives the new commit's short hash.
   */
  abstract commit(
    root: string,
    changes: readonly CommitPath[],
    message: string,
  ): Promise<Result<string, WorkspaceFailure>>;
}
