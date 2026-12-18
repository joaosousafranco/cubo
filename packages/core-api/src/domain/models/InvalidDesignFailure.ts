import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A mock-up or deck the office cannot keep, or a vote it cannot take; the message says why. */
export class InvalidDesignFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
