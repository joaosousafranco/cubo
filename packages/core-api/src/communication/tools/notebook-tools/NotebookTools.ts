import { MAX_PROPOSALS, NOTEBOOK_KINDS } from '@cubo/contract/kernel/Notebook';
import { Fail, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { InvalidNotebookEntryFailure } from '../../../domain/models/InvalidNotebookEntryFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NotebookService } from '../../../domain/services/notebook-service/NotebookService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/** The tool a person proposes what their task taught the floor with: it rides in the review packet until the user decides. */
@Injectable()
export class NotebookTools extends ToolFamily {
  constructor(
    private readonly notebook: NotebookService,
    private readonly journal: TaskJournal,
    private readonly staff: StaffRepository,
  ) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'notebook_propose',
        description:
          "Proposes an entry for the floor's notebook: what the next person on this floor should know before they start. " +
          'Use it when your work is done, for what you learned that is not written down: a convention of the project, a ' +
          'gotcha that cost you time, a decision and why, or where something lives. One fact per entry, in a sentence or ' +
          `two; at most ${MAX_PROPOSALS} per task. It waits for the user; every task on the floor starts with the kept ones.`,
        input: z.object({
          kind: z.enum(NOTEBOOK_KINDS).describe('convention, gotcha, decision or link.'),
          text: z.string().describe('The entry, at most 600 characters.'),
          paths: z
            .array(z.string())
            .optional()
            .describe("Files in the floor's folder it is about, as written from there; at most 5."),
        }),
        run: async ({ taskId }, input) => {
          const task = this.journal.get(taskId);
          if (!task) return Fail(new ToolRefusal('This task is gone.'));
          const [person] = task.staffId ? await this.staff.get(task.staffId) : [undefined];
          const [, failure] = await this.notebook.propose(taskId, input, person?.name);
          if (failure) {
            const why = isFailure(InvalidNotebookEntryFailure)(failure)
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
