import { Failure } from '@jsfsi-core/ts-crossplatform';

export class InvalidHarnessFailure extends Failure {
  constructor(public readonly reason: string) {
    super();
  }
}
