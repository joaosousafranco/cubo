import type { AutomationPlan, EventProposalKind } from '@cubo/contract/kernel/EventSources';

/** Where a proposal stands: waiting for the user, or decided by them from the console. */
export type EventProposalState = 'pending' | 'approved' | 'declined';

/**
 * What an agent proposed for an automation, kept until the user decides. Nothing the agent says changes the automation:
 * a `trigger` asks to start it on a source's events, a `change` asks to change what an automation that already starts on
 * events does. Only the paired console approves, so only the console chooses the event types.
 */
export type EventTriggerProposal = {
  readonly id: string;
  readonly taskId: string;
  readonly kind: EventProposalKind;
  readonly state: EventProposalState;
  readonly requestedAt: string;
  /** Exactly what approving sets up, as the console shows it; a `trigger`'s event types are the user's to choose. */
  readonly runs: AutomationPlan;
  /** The automation as it was when `runs` was made: approving is refused once it differs. */
  readonly over: AutomationPlan;
  /** It took the place of one that was waiting. */
  readonly updated?: boolean;
  /** When the user decided, and from where: always the paired console. */
  readonly decidedAt?: string;
  readonly by?: 'console-session';
};
