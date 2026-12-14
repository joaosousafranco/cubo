import { Failure } from '@jsfsi-core/ts-crossplatform';

export class HarnessNotFoundFailure extends Failure {
  constructor(public readonly harnessId: string) {
    super();
  }
}
