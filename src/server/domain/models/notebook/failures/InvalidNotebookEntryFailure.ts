import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A notebook entry the floor cannot keep; the message says why. */
export class InvalidNotebookEntryFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
