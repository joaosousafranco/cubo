import { CHECK_STATES, NEXT_RUN_STATES, PULL_REQUEST_STATES } from '@cubo/contract/kernel/Review';
import { Fail, type Failure, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { DeskTaskFailure } from '../../../domain/models/DeskTaskFailure';
import { NoBranchFailure } from '../../../domain/models/NoBranchFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ReviewDesk } from '../../../domain/services/review-desk/ReviewDesk';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

const SETTLED = {
  delivered: 'Reported: the work is delivered, and this task closes.',
  dropped: 'Reported: the pull request was closed, so the work is dropped and this task closes.',
} as const;

/**
 * The review tool every task has: its lead reports the pull request it opened, so the review desk follows it until it is
 * merged and the next run of its base is green.
 */
@Injectable()
export class ReviewTools extends ToolFamily {
  constructor(private readonly desk: ReviewDesk) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'delivery_report',
        description:
          'Report the pull request you opened for this task’s branch, and report again whenever it changes: its address, ' +
          'whether it is open, merged or closed, how its checks are doing, and how the first run of the base after the merge ' +
          'went (its next run). The office follows it on the review desk and counts the work delivered once it is merged and ' +
          'its next run is green; leave `nextRun` out when the project has no such run. A closed pull request drops the ' +
          'work. Use your own tools to read the pull request; the office never calls the git host itself.',
        input: z.object({
          url: z.string().url().optional().describe('The pull request’s address.'),
          state: z.enum(PULL_REQUEST_STATES),
          checks: z
            .enum(CHECK_STATES)
            .optional()
            .describe('How the pull request’s checks are doing.'),
          nextRun: z
            .enum(NEXT_RUN_STATES)
            .optional()
            .describe('How the first run of the base after the merge went.'),
        }),
        run: async ({ taskId }, report) => {
          const [outcome, failure] = await this.desk.report(taskId, report);
          if (failure) {
            return Fail(new ToolRefusal(this.refusal(failure)));
          }
          if (outcome) return Ok(SETTLED[outcome === 'dropped' ? 'dropped' : 'delivered']);
          return Ok(
            'Reported. The office follows this pull request on the review desk until it is merged and its next run is green; report again when that changes.',
          );
        },
      }),
    ];
  }

  private refusal(failure: Failure): string {
    if (isFailure(NoBranchFailure)(failure))
      return 'Not reported: this task works in the floor’s folder, on no branch of its own, so there is no pull request to follow.';
    if (isFailure(DeskTaskFailure)(failure))
      return 'Not reported: the floor director’s desk follows no pull request; the director routes the work, and never builds it.';
    return 'Not reported: this task is gone.';
  }
}
