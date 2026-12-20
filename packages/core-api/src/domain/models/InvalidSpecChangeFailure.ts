import { Failure } from '@jsfsi-core/ts-crossplatform';

/** An intended change to the floor's spec, or a check of one, that cannot be kept; the message says why to the agent. */
export class InvalidSpecChangeFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
