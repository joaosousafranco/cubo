import {
  MAX_SCRIPT_PROPOSALS,
  MAX_SCRIPT_SAVES,
  MAX_SCRIPT_USES,
  SCRIPT_STAGING,
} from '@cubo/contract/kernel/KeptScripts';
import { Fail, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { InvalidKeptScriptFailure } from '../../../domain/models/InvalidKeptScriptFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { KeptScriptsService } from '../../../domain/services/kept-scripts-service/KeptScriptsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/** The tool a person proposes keeping a script with: it rides in the review packet until the user decides. */
@Injectable()
export class ScriptTools extends ToolFamily {
  constructor(
    private readonly scripts: KeptScriptsService,
    private readonly journal: TaskJournal,
    private readonly staff: StaffRepository,
  ) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'scripts_propose',
        description:
          'Proposes keeping a script you wrote, so later tasks on this floor run it instead of redoing its work. Write it ' +
          `first in ${SCRIPT_STAGING}/ in your folder (ignored by git). Use it for a script worth running again; one that ` +
          'belongs to the project goes in the repository instead. Propose one on your own when your work was deterministic and ' +
          'would repeat. It waits for the user; at most ' +
          `${MAX_SCRIPT_PROPOSALS} per task.`,
        input: z.object({
          path: z
            .string()
            .describe(
              `The script's path from your folder, inside ${SCRIPT_STAGING}/, such as ${SCRIPT_STAGING}/db-report.mjs.`,
            ),
          name: z.string().describe('Its name, in kebab-case, such as db-report.'),
          description: z.string().describe('What it does, in a sentence; at most 300 characters.'),
          usage: z
            .string()
            .describe(
              'How to run it, with {path} where its full path goes, such as: node {path} data.db',
            ),
          saves: z
            .string()
            .max(MAX_SCRIPT_SAVES)
            .optional()
            .describe(
              `What it saves, in one sentence of at most ${MAX_SCRIPT_SAVES} characters, such as: Runs in about a second; this task used ~40k tokens doing it by hand. Optional.`,
            ),
          uses: z
            .array(z.string())
            .max(MAX_SCRIPT_USES)
            .optional()
            .describe(
              `The tools it uses, by command name, such as ["node", "jq"]; at most ${MAX_SCRIPT_USES}. Optional.`,
            ),
        }),
        run: async ({ taskId }, input) => {
          const task = this.journal.get(taskId);
          if (!task) return Fail(new ToolRefusal('This task is gone.'));
          const [person] = task.staffId ? await this.staff.get(task.staffId) : [undefined];
          const [, failure] = await this.scripts.propose(taskId, input, person?.name);
          if (failure) {
            const why = isFailure(InvalidKeptScriptFailure)(failure)
              ? failure.message
              : 'The office could not save it.';
            return Fail(new ToolRefusal(`Not proposed: ${why}`));
          }
          return Ok('Proposed. The user keeps, edits or drops it with your work.');
        },
      }),
    ];
  }
}
