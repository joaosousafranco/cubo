import { Failure } from '@jsfsi-core/ts-crossplatform';

/**
 * A task's branch conflicts with the base it was to merge into (`into`) in `files`: nothing was merged, and the branch
 * stays as it was, for its person to merge the base in and resolve.
 */
export class MergeConflictFailure extends Failure {
  /** The conflict in plain words, for whoever reads the failure without translating it. */
  readonly message: string;

  constructor(
    public readonly into: string,
    public readonly files: readonly string[],
  ) {
    super();
    this.message = `The branch conflicts with ${into} in ${files.join(', ')}.`;
  }
}
