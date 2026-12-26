/** The office's own key for the digest of a tool proposal's plan. It is never shown, and no agent has it. */
export abstract class ProposalKey {
  /** The key, the same for as long as the office's data folder lives. */
  abstract key(): string;
}
