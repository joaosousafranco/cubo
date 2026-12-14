import { Failure } from '@jsfsi-core/ts-crossplatform';

export class HarnessInUseFailure extends Failure {
  constructor(
    public readonly harnessId: string,
    public readonly agentTypeCount: number,
  ) {
    super();
  }
}
