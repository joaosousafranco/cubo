import { Failure } from '@jsfsi-core/ts-crossplatform';

/**
 * The base a task's branch was to merge into (`into`) is checked out with changes nobody committed: nothing was merged,
 * so none of them is mixed into the merge.
 */
export class BaseUncommittedFailure extends Failure {
  /** The refusal in plain words, for whoever reads the failure without translating it. */
  readonly message: string;

  constructor(public readonly into: string) {
    super();
    this.message = `${into} has changes nobody committed; commit them first.`;
  }
}
