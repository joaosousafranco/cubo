import { Failure } from '@jsfsi-core/ts-crossplatform';

export class InvalidAgentTypeFailure extends Failure {
  constructor(public readonly reason: string) {
    super();
  }
}
