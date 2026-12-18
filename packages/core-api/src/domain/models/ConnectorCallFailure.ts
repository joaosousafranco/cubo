import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A connection that did not answer as it should: it could not be reached, refused the sign-in or sent back an error. */
export class ConnectorCallFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
