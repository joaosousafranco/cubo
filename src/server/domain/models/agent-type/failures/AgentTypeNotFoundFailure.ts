import { Failure } from '@jsfsi-core/ts-crossplatform';

export class AgentTypeNotFoundFailure extends Failure {
  constructor(public readonly agentTypeId: string) {
    super();
  }
}
