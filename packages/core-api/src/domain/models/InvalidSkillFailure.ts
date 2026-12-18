import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A SKILL.md the library cannot keep; the message says why. */
export class InvalidSkillFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
