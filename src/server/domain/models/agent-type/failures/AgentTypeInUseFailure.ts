import { Failure } from '@jsfsi-core/ts-crossplatform';

export class AgentTypeInUseFailure extends Failure {
  constructor(
    public readonly agentTypeId: string,
    public readonly staffCount: number,
  ) {
    super();
  }
}
