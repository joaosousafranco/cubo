import { TestModels } from '../../../test/TestModels';
import { TOOL_PROPOSAL_STATES, type ToolProposalState } from './ToolProposal';

const { toolProposalStates } = new TestModels();

describe('ToolProposalStates', () => {
  it.each<[ToolProposalState, ToolProposalState]>([
    ['pending', 'approved'],
    ['pending', 'skipped'],
    ['pending', 'declined'],
    ['pending', 'cannot-install'],
    ['cannot-install', 'skipped'],
    ['cannot-install', 'declined'],
    ['approved', 'installing'],
    ['approved', 'expired'],
    ['installing', 'installed'],
    ['installing', 'failed'],
    ['installing', 'cancelled'],
    ['approved', 'failed'],
    ['approved', 'declined'],
    ['expired', 'approved'],
    ['cancelled', 'approved'],
    ['failed', 'approved'],
    ['failed', 'skipped'],
    ['failed', 'declined'],
    ['cancelled', 'skipped'],
    ['cancelled', 'declined'],
    ['expired', 'skipped'],
    ['expired', 'declined'],
  ])('moves from %s to %s', (from, to) => {
    // Act
    const allowed = toolProposalStates.canMove(from, to);

    // Assert
    expect(allowed).toBe(true);
  });

  it.each<[ToolProposalState, ToolProposalState]>([
    ['pending', 'installing'],
    ['cannot-install', 'approved'],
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

  it('is final only once skipped or declined, or done', () => {
    // Act
    const finals = TOOL_PROPOSAL_STATES.filter((state) => toolProposalStates.isFinal(state));

    // Assert
    expect(finals).toEqual(['installed', 'skipped', 'declined']);
  });
});
