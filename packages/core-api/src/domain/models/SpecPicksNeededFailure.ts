import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The task's intended change has `count` deltas the floor's spec moved past: each needs a pick before it ships. */
export class SpecPicksNeededFailure extends Failure {
  constructor(
    public readonly taskId: string,
    public readonly count: number,
  ) {
    super();
  }
}
