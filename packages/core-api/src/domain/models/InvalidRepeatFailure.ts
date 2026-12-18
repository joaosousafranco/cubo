import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The repeat cannot be set or changed as asked; the message says why, for the agent. */
export class InvalidRepeatFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
