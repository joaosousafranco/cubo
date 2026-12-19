import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A script the office cannot keep, or a change to one it cannot make; the message says why. */
export class InvalidKeptScriptFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
