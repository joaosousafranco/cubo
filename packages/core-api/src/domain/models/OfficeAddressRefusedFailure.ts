import type { CommandRefusal } from '@cubo/contract/kernel/CommandRefusal';
import { Failure } from '@jsfsi-core/ts-crossplatform';

import { OFFICE_ADDRESS_REFUSAL } from './OfficeAddresses';

/** A command an agent asked to start names the office's own address: the office refused it without asking anyone. */
export class OfficeAddressRefusedFailure extends Failure {
  /** Why, for the console to word to the user. */
  get refusal(): CommandRefusal {
    return { kind: 'officeAddress' };
  }

  /** What the agent is told. */
  get explanation(): string {
    return OFFICE_ADDRESS_REFUSAL;
  }
}
