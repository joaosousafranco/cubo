import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A PLAYBOOK.md the library cannot keep; the message says why. */
export class InvalidPlaybookFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
