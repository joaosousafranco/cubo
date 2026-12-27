import { Injectable } from '@nestjs/common';
import type { ToolProposalState } from './ToolProposal';

const MOVES: Readonly<Record<ToolProposalState, readonly ToolProposalState[]>> = {
  pending: ['approved', 'skipped', 'declined', 'cannot-install'],
  approved: ['installing', 'expired'],
  installing: ['installed', 'failed', 'cancelled'],
  installed: [],
  failed: [],
  cancelled: [],
  skipped: [],
  declined: [],
  'cannot-install': ['skipped', 'declined'],
  expired: [],
};

/**
 * The moves a proposal makes: from `pending` it is decided, then only an approved one installs. A note that cannot be
 * installed waits too, so the user can clear it.
 */
@Injectable()
export class ToolProposalStates {
  canMove(from: ToolProposalState, to: ToolProposalState): boolean {
    return MOVES[from].includes(to);
  }

  /** Whether nothing more happens to a proposal in this state. */
  isFinal(state: ToolProposalState): boolean {
    return MOVES[state].length === 0;
  }
}
