import { Failure } from '@jsfsi-core/ts-crossplatform';

/**
 * A task's branch brings nothing the base it was to merge into (`into`) does not have yet, and none of its own work is
 * there either: nothing was merged, and the task is not delivered.
 */
export class NothingToMergeFailure extends Failure {
  /** The refusal in plain words, for whoever reads the failure without translating it. */
  readonly message: string;

  constructor(
    public readonly branch: string,
    public readonly into: string,
  ) {
    super();
    this.message = `${branch} brings nothing ${into} does not have yet: there is nothing to merge.`;
  }
}
