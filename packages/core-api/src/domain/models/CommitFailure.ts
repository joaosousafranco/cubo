import { Failure } from '@jsfsi-core/ts-crossplatform';

/**
 * Git refused to commit the files nobody committed in a task's worktree (`reason`, what it said: a hook, an identity, a
 * half-done merge): nothing was shipped, and the index is as it was.
 */
export class CommitFailure extends Failure {
  constructor(public readonly reason: string) {
    super();
  }
}
