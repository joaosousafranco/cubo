import { Failure } from '@jsfsi-core/ts-crossplatform';

/**
 * A task's worktree has `count` files nobody committed: its branch would merge, go to a pull request or be kept without
 * them, so the office does nothing until the user asks it to commit them first.
 */
export class UncommittedWorkFailure extends Failure {
  constructor(public readonly count: number) {
    super();
  }
}
