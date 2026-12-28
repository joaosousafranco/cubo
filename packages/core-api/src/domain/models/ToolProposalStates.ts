import { Injectable } from '@nestjs/common';
import type { ToolProposalState } from './ToolProposal';

const MOVES: Readonly<Record<ToolProposalState, readonly ToolProposalState[]>> = {
  pending: ['approved', 'skipped', 'declined', 'cannot-install'],
  approved: ['installing', 'expired', 'failed', 'declined'],
  installing: ['installed', 'failed', 'cancelled'],
  installed: [],
  failed: ['approved', 'skipped', 'declined'],
  cancelled: ['approved', 'skipped', 'declined'],
  skipped: [],
  declined: [],
  'cannot-install': ['skipped', 'declined'],
  expired: ['approved', 'skipped', 'declined'],
};

/**
 * The moves a proposal makes: from `pending` it is decided, then only an approved one installs. One that did not end
 * installed can be approved again, or dismissed. A note that cannot be installed waits too, so the user can clear it.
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
