/** Why a stored tool proposal was left out on load. */
export type DroppedProposal = 'not-a-proposal' | 'unverified-plan';

/**
 * Where the office says what it left out of the stored tool proposals, never what was in them, and why an install
 * failed inside the office, with secrets already hidden.
 */
export abstract class ProposalLog {
  abstract dropped(reasons: readonly DroppedProposal[]): void;
  abstract failed(proposalId: string, cause: string): void;
}
