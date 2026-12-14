import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The floor has no such workspace: its folder, or the worktree of one of its open tasks. */
export class WorkspaceNotFoundFailure extends Failure {
  constructor(public readonly workspaceId: string) {
    super();
  }
}
