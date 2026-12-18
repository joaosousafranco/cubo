import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A repeat's check command could not run, or did not succeed; the run then starts as without one. */
export class CheckFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
