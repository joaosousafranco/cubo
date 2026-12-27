import { Failure } from '@jsfsi-core/ts-crossplatform';

/** There is no proposal waiting for the user with that id: it never was, or it was decided already. */
export class EventProposalNotFoundFailure extends Failure {
  constructor(public readonly proposalId: string) {
    super();
  }
}
