import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A skill source the library cannot keep; the message says why. */
export class InvalidSkillSourceFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
