import { Failure } from '@jsfsi-core/ts-crossplatform';

import { OFFICE_ADDRESS_REFUSAL } from './OfficeAddresses';

/** A command an agent asked to start names the office's own address: the office refused it without asking anyone. */
export class OfficeAddressRefusedFailure extends Failure {
  /** What the agent is told. */
  get explanation(): string {
    return OFFICE_ADDRESS_REFUSAL;
  }
}
