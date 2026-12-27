import type { EventProposalKind } from '@cubo/contract/kernel/EventSources';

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
  /** `trigger`: the source asked for. */
  readonly sourceId?: string;
  /** What the automation does at each run: the agent's words. */
  readonly instruction: string;
  readonly check?: string;
  readonly everySeconds?: number;
  /** When the user decided, and from where: always the paired console. */
  readonly decidedAt?: string;
  readonly by?: 'console-session';
};
