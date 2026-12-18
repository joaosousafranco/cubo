import { Failure } from '@jsfsi-core/ts-crossplatform';

export class HarnessUnavailableFailure extends Failure {
  constructor(
    public readonly harnessId: string,
    public readonly message: string,
  ) {
    super();
  }
}
