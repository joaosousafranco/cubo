import { CustomLogger } from '@jsfsi-core/ts-nestjs';

import { LoggerProposalLog } from './LoggerProposalLog';

describe('LoggerProposalLog', () => {
  it('warns once with the count and the reasons, and nothing of what was left out', () => {
    // Arrange
    const warn = vi.spyOn(CustomLogger.prototype, 'warn').mockImplementation(() => undefined);

    // Act
    new LoggerProposalLog().dropped(['not-a-proposal', 'unverified-plan', 'not-a-proposal']);

    // Assert
    expect(warn.mock.calls).toEqual([
      ['Left out 3 stored tool proposal(s) on load: 2 not a proposal, 1 plan not verified.'],
    ]);
    warn.mockRestore();
  });
});
