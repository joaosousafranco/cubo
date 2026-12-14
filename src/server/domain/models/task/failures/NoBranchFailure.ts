import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The task works in the floor's folder, on no branch of its own, so it has no pull request to follow. */
export class NoBranchFailure extends Failure {
  constructor(public readonly taskId: string) {
    super();
  }
}
