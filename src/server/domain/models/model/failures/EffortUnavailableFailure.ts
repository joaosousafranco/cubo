import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The effort chosen for a person is not one their model offers now; the message lists what it offers. */
export class EffortUnavailableFailure extends Failure {
  readonly message: string;

  constructor(
    public readonly effortId: string,
    public readonly available: readonly string[],
  ) {
    super();
    this.message = `The effort "${effortId}" is not available for this model. Choose another: ${available.join(', ')}.`;
  }
}
