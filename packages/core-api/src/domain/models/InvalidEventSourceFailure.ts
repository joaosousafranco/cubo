import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The event source cannot be made as asked; the message says why. */
export class InvalidEventSourceFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
