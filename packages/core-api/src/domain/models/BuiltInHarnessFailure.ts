import { Failure } from '@jsfsi-core/ts-crossplatform';

export class BuiltInHarnessFailure extends Failure {
  constructor(public readonly harnessId: string) {
    super();
  }
}
