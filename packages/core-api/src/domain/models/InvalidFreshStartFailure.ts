import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The task cannot be started fresh as asked; the message says why. */
export class InvalidFreshStartFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
