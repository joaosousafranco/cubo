import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A connection the office cannot keep as given: a missing name, address or sign-in detail. */
export class InvalidConnectorFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
