import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Nobody on the floor is of the agent type, and automatic hiring is off. */
export class NoAssigneeFailure extends Failure {
  constructor(
    public readonly agentTypeId: string,
    public readonly typeTitle: string,
  ) {
    super();
  }
}
