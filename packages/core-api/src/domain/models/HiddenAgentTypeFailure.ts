import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A hidden built-in type belongs to the office: nobody changes or removes it. */
export class HiddenAgentTypeFailure extends Failure {
  constructor(public readonly agentTypeId: string) {
    super();
  }
}
