import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A visitor that cannot move in: gone from the door, or not one the type's harness can pick up; the message says why. */
export class VisitorFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
