import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A spec edit the floor cannot keep: the field it is about, and why. */
export class InvalidSpecFailure extends Failure {
  constructor(
    public readonly field: string,
    public readonly message: string,
  ) {
    super();
  }
}
