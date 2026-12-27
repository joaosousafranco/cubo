import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The automation is no longer as it was when the proposal was made, so approving it would not give what it showed. */
export class EventProposalOutdatedFailure extends Failure {
  constructor(public readonly proposalId: string) {
    super();
  }
}
