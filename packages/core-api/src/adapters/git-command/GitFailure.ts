import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';

/**
 * Git ran and exited with a failure; its exit code tells which, such as 1 for a merge that conflicts. A git stopped by a
 * signal has none.
 */
export class GitFailure extends WorkspaceFailure {
  constructor(
    message: string,
    public readonly exitCode: number | undefined,
  ) {
    super(message);
  }
}
