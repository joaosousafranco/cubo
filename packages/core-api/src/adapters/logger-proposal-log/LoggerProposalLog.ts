import { CustomLogger } from '@jsfsi-core/ts-nestjs';
import { Injectable } from '@nestjs/common';

import { type DroppedProposal, ProposalLog } from '../../domain/ports/ProposalLog';

const REASONS: Readonly<Record<DroppedProposal, string>> = {
  'not-a-proposal': 'not a proposal',
  'unverified-plan': 'plan not verified',
};

@Injectable()
export class LoggerProposalLog extends ProposalLog {
  private readonly logger = new CustomLogger(LoggerProposalLog.name);

  dropped(reasons: readonly DroppedProposal[]): void {
    const counts = [...new Set(reasons)].map(
      (reason) => `${reasons.filter((each) => each === reason).length} ${REASONS[reason]}`,
    );
    this.logger.warn(
      `Left out ${reasons.length} stored tool proposal(s) on load: ${counts.join(', ')}.`,
    );
  }

  failed(proposalId: string, cause: string): void {
    this.logger.error(`The office failed while it ran the install of ${proposalId}: ${cause}`);
  }
}
