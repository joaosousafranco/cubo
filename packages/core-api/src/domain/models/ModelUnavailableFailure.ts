import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The model chosen for a person is not one the harness offers now; the message lists what it offers. */
export class ModelUnavailableFailure extends Failure {
  readonly message: string;

  constructor(
    public readonly modelId: string,
    public readonly available: readonly string[],
  ) {
    super();
    this.message = `The model "${modelId}" is not available now. Choose another: ${available.join(', ')}.`;
  }
}
