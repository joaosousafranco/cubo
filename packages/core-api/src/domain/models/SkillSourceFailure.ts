import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A skill source could not be read, or has no such skill; the message says why. */
export class SkillSourceFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
