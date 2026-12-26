import { Fail, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { ProposalRefusal } from '../../../domain/models/ProposalRefusal';
import {
  MAX_EVIDENCE,
  MAX_INSTEAD,
  MAX_TOOL_PROPOSALS,
  MAX_WHY,
} from '../../../domain/models/ToolProposal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolProposalsService } from '../../../domain/services/tool-proposals-service/ToolProposalsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/** The tool an agent asks the user to let the office install. It only proposes: the user decides, and nothing installs here. */
@Injectable()
export class ToolProposalTools extends ToolFamily {
  constructor(
    private readonly proposals: ToolProposalsService,
    private readonly journal: TaskJournal,
    private readonly staff: StaffRepository,
  ) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'tools_propose',
        description:
          'Asks the user to let the office install a missing tool; you name no command. It waits: carry on with ' +
          `\`instead\`. At most ${MAX_TOOL_PROPOSALS} per task.`,
        input: z.strictObject({
          tool: z.string(),
          why: z.string().max(MAX_WHY).describe('What it is for here.'),
          instead: z.string().max(MAX_INSTEAD).optional().describe('If declined.'),
          evidence: z.string().max(MAX_EVIDENCE).optional().describe('What you checked.'),
          packages: z
            .strictObject({
              brew: z.string().optional(),
              apt: z.string().optional(),
              winget: z.string().optional(),
            })
            .optional()
            .describe('Package id per manager, if not on the list.'),
        }),
        run: async ({ taskId }, input) => {
          const task = this.journal.get(taskId);
          if (!task) return Fail(new ToolRefusal('This task is gone.'));
          const [person] = task.staffId ? await this.staff.get(task.staffId) : [undefined];
          const [proposed, failure] = await this.proposals.propose(taskId, input, person?.name);
          if (failure) return Fail(new ToolRefusal(this.refusalText(failure)));
          const { proposal, joined } = proposed;
          if (joined && proposal.cannotInstall) {
            return Ok(
              `Joined the proposal for ${proposal.tool}, which the office cannot install on this system. The user sees the package ids.`,
            );
          }
          if (joined) {
            return Ok(`Joined the pending proposal for ${proposal.tool}. It waits for the user.`);
          }
          if (proposal.cannotInstall) {
            return Ok(
              `Proposed ${proposal.tool}, but the office cannot install it on this system: ${proposal.cannotInstall.message} The user sees the package ids.`,
            );
          }
          const note = proposal.plan?.pinned
            ? ''
            : ' Homebrew installs the formula’s current version: the command does not pin one.';
          return Ok(
            `Proposed ${proposal.tool}: the user decides, and nothing is installed yet. Do not run an install yourself; carry on without it.${note}`,
          );
        },
      }),
    ];
  }

  private refusalText(failure: unknown): string {
    if (!isFailure(ProposalRefusal)(failure)) return 'Not proposed: the office could not save it.';
    const near =
      failure.nearNames.length > 0 ? ` Near names: ${failure.nearNames.join(', ')}.` : '';
    return `Not proposed: ${failure.message}${near}`;
  }
}
