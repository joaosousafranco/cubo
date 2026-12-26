import { TestModels } from '../../../test/TestModels';
import { TOOL_PROPOSAL_STATES, type ToolProposalState } from './ToolProposal';

const { toolProposalStates } = new TestModels();

describe('ToolProposalStates', () => {
  it.each<[ToolProposalState, ToolProposalState]>([
    ['pending', 'approved'],
    ['pending', 'skipped'],
    ['pending', 'declined'],
    ['pending', 'cannot-install'],
    ['approved', 'installing'],
    ['approved', 'expired'],
    ['installing', 'installed'],
    ['installing', 'failed'],
    ['installing', 'cancelled'],
  ])('moves from %s to %s', (from, to) => {
    // Act
    const allowed = toolProposalStates.canMove(from, to);

    // Assert
    expect(allowed).toBe(true);
  });

  it.each<[ToolProposalState, ToolProposalState]>([
    ['pending', 'installing'],
    ['pending', 'installed'],
    ['skipped', 'approved'],
    ['declined', 'approved'],
    ['approved', 'installed'],
    ['installed', 'pending'],
  ])('does not move from %s to %s', (from, to) => {
    // Act
    const allowed = toolProposalStates.canMove(from, to);

    // Assert
    expect(allowed).toBe(false);
  });

  it('is final in every state but pending, approved and installing', () => {
    // Act
    const finals = TOOL_PROPOSAL_STATES.filter((state) => toolProposalStates.isFinal(state));

    // Assert
    expect(finals).toEqual([
      'installed',
      'failed',
      'cancelled',
      'skipped',
      'declined',
      'cannot-install',
      'expired',
    ]);
  });
});
