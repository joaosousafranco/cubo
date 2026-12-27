import type {
  ApproveRefusedView,
  ToolInstallView,
  ToolProposalView,
} from '@cubo/contract/kernel/ToolsForScripts';
import { Injectable } from '@nestjs/common';

import { APPROVAL_TTL_MS, type InstallRecord, type ToolProposal } from './ToolProposal';

/** What a proposal shows the console: the plan as the card draws it, never its argv or program, and no path. */
@Injectable()
export class ToolProposalViews {
  view(
    proposal: ToolProposal,
    approveOffered = false,
    approveRefused?: ApproveRefusedView,
  ): ToolProposalView {
    const { plan, cannotInstall, install } = proposal;
    return {
      id: proposal.id,
      floorId: proposal.floorId,
      tool: proposal.tool,
      why: proposal.why,
      ...(proposal.instead ? { instead: proposal.instead } : {}),
      ...(proposal.evidence ? { evidence: proposal.evidence } : {}),
      taskIds: proposal.taskIds,
      state: proposal.state,
      ...(plan
        ? {
            plan: {
              method: plan.plan.method,
              command: plan.command,
              packageId: plan.plan.packageId,
              version: plan.plan.version,
              pinned: plan.pinned,
              source: plan.source,
              ...(plan.publisher ? { publisher: plan.publisher } : {}),
              publisherVerified: plan.publisherVerified,
              scope: plan.scope,
              elevation: plan.elevation,
              known: plan.known,
              looksLike: plan.looksLike,
              managerSays: plan.managerSays,
              digest: plan.digest,
            },
          }
        : {}),
      ...(install ? { install: this.installView(install) } : {}),
      ...(approveOffered ? { approveOffered } : {}),
      ...(approveRefused ? { approveRefused } : {}),
      ...this.expiry(proposal),
      ...(cannotInstall
        ? { cannotInstall: { message: cannotInstall.message, ids: cannotInstall.ids } }
        : {}),
      createdAt: proposal.createdAt,
    };
  }

  private expiry({ state, install }: ToolProposal): { approvalExpiresAt?: string } {
    const approved = state === 'approved' ? Date.parse(String(install?.approvedAt)) : Number.NaN;
    return Number.isNaN(approved)
      ? {}
      : { approvalExpiresAt: new Date(approved + APPROVAL_TTL_MS).toISOString() };
  }

  private installView({ approvedAt: _kept, ...shown }: InstallRecord): ToolInstallView {
    return shown;
  }
}
