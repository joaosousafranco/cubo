import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The office did not give the work out, and says why in words the agent can act on. */
export class DelegationRefusedFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
