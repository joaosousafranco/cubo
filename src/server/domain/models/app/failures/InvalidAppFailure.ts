import { Failure } from '@jsfsi-core/ts-crossplatform';

/** An APP.md the office cannot install, or an app that cannot do what was asked; the message says why. */
export class InvalidAppFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
