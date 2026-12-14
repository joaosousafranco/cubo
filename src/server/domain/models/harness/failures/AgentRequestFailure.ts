import { Failure } from '@jsfsi-core/ts-crossplatform';

export class AgentRequestFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
