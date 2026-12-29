import { TestModels } from '../../../test/TestModels';
import type { ToolProposal } from './ToolProposal';
import { ToolProposalViews } from './ToolProposalViews';

const models = new TestModels();

function proposal(overrides: Partial<ToolProposal> = {}): ToolProposal {
  const [plan] = models.installPlans.build({ method: 'brew', packageId: 'jq', version: '1.7.1' });
  const [sealed] = models.proposedPlans.seal(
    {
      plan: plan!,
      source: 'homebrew/core',
      publisher: 'jqlang',
      publisherVerified: true,
      scope: 'user',
      elevation: 'none',
      command: plan!.display,
      known: true,
      managerSays: { description: 'JSON processor' },
    },
    ['jq2'],
    { floorId: 'floor-1', tool: 'jq', ids: {} },
  );
  return {
    id: 'p1',
    floorId: 'f1',
    tool: 'jq',
    ids: {},
    why: 'To read JSON.',
    instead: 'Use node.',
    evidence: 'Checked.',
    taskIds: ['t1'],
    state: 'pending',
    plan: sealed!,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...overrides,
  };
}

describe('ToolProposalViews', () => {
  describe('happy path', () => {
    it('shows the plan as the card draws it, with its digest and without argv, program or update time', () => {
      // Arrange
      const stored = proposal();

      // Act
      const view = models.toolProposalViews.view(stored);

      // Assert
      expect(view).toEqual({
        id: 'p1',
        floorId: 'f1',
        tool: 'jq',
        why: 'To read JSON.',
        instead: 'Use node.',
        evidence: 'Checked.',
        taskIds: ['t1'],
        state: 'pending',
        plan: {
          method: 'brew',
          command: 'brew install --formula homebrew/core/jq',
          packageId: 'jq',
          version: '1.7.1',
          pinned: false,
          source: 'homebrew/core',
          publisher: 'jqlang',
          publisherVerified: true,
          scope: 'user',
          elevation: 'none',
          known: true,
          looksLike: ['jq2'],
          managerSays: { description: 'JSON processor' },
          digest: stored.plan?.digest,
        },
        createdAt: '2026-01-01T00:00:00.000Z',
      });
    });
  });

  describe('edge cases', () => {
    it('leaves out what a proposal does not have, and shows why a tool cannot be installed here', () => {
      // Arrange
      const stored = proposal({
        instead: undefined,
        evidence: undefined,
        plan: undefined,
        state: 'cannot-install',
        cannotInstall: { why: 'manager-missing', message: 'No manager.', ids: { brew: 'jq' } },
      });

      // Act
      const view = models.toolProposalViews.view(stored);

      // Assert
      expect(view).toEqual({
        id: 'p1',
        floorId: 'f1',
        tool: 'jq',
        why: 'To read JSON.',
        taskIds: ['t1'],
        state: 'cannot-install',
        cannotInstall: { message: 'No manager.', ids: { brew: 'jq' } },
        createdAt: '2026-01-01T00:00:00.000Z',
      });
    });

    it('says approving is offered, and what became of the approval, with its time', () => {
      // Arrange
      const install = {
        approvedAt: '2026-01-02T00:00:00.000Z',
        approvedVersion: '1.7.1',
        installedVersion: '1.6',
        why: 'other-version' as const,
        detail: 'jq 1.6 is already there',
        restartPending: true as const,
      };

      // Act
      const view = models.toolProposalViews.view(proposal({ state: 'failed', install }), true);

      // Assert
      expect({ install: view.install, offered: view.approveOffered }).toEqual({
        install,
        offered: true,
      });
    });

    it('says why approving is not offered', () => {
      // Act
      const view = models.toolProposalViews.view(proposal(), false, 'system');

      // Assert
      expect(view.approveRefused).toBe('system');
    });

    it('says no expiry once the approval is no longer waiting', () => {
      // Arrange
      const install = { approvedAt: '2026-01-02T00:00:00.000Z', approvedVersion: '1.7.1' };

      // Act
      const view = new ToolProposalViews().view(proposal({ state: 'installing', install }));

      // Assert
      expect(view).not.toHaveProperty('approvalExpiresAt');
    });

    it('says when a waiting approval expires', () => {
      // Arrange
      const install = { approvedAt: '2026-01-02T00:00:00.000Z', approvedVersion: '1.7.1' };

      // Act
      const view = models.toolProposalViews.view(proposal({ state: 'approved', install }));

      // Assert
      expect(view.approvalExpiresAt).toBe('2026-01-03T00:00:00.000Z');
    });

    it('says no expiry for an approval time it cannot read', () => {
      // Arrange
      const install = { approvedAt: 'soon', approvedVersion: '1.7.1' };

      // Act
      const view = models.toolProposalViews.view(proposal({ state: 'approved', install }));

      // Assert
      expect(view).not.toHaveProperty('approvalExpiresAt');
    });

    it('leaves out the publisher when the manager gave none', () => {
      // Arrange
      const base = proposal();
      const stored = proposal({ plan: base.plan && { ...base.plan, publisher: undefined } });

      // Act
      const view = models.toolProposalViews.view(stored);

      // Assert
      expect(view.plan).not.toHaveProperty('publisher');
    });

    it('says a proposal was replaced only when it was', () => {
      // Act
      const replaced = models.toolProposalViews.view(proposal(), false, undefined, true);
      const current = models.toolProposalViews.view(proposal());

      // Assert
      expect(replaced.replaced).toBe(true);
      expect(current).not.toHaveProperty('replaced');
    });
  });
});
