import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A skill or agent type a registry brings is read-only: a sync changes it, and turning the registry off hides it. */
export class RegistryEntryFailure extends Failure {
  constructor(
    public readonly entryId: string,
    public readonly registry: string,
  ) {
    super();
  }
}
