/** Why a stored tool proposal was left out on load. */
export type DroppedProposal = 'not-a-proposal' | 'unverified-plan';

/** Where the office says what it left out of the stored tool proposals. It never holds what was in them. */
export abstract class ProposalLog {
  abstract dropped(reasons: readonly DroppedProposal[]): void;
}
