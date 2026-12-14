import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A deck that could not be made into a file; the message says why. */
export class ExportFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
