import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A capability, or one of its requirements, that the floor's spec does not have. */
export class SpecNotFoundFailure extends Failure {
  constructor(
    public readonly capabilityId: string,
    public readonly requirementId?: string,
  ) {
    super();
  }
}
