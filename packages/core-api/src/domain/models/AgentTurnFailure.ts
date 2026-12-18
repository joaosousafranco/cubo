import { Failure } from '@jsfsi-core/ts-crossplatform';

export class AgentTurnFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
