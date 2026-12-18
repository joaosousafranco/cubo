import { Failure } from '@jsfsi-core/ts-crossplatform';

export class HarnessAuthenticationFailure extends Failure {
  constructor(
    public readonly harnessId: string,
    public readonly message: string,
  ) {
    super();
  }
}
