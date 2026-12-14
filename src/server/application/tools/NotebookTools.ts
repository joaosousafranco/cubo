import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { MAX_PROPOSALS, NOTEBOOK_KINDS } from '#shared/kernel/Notebook';

import { InvalidNotebookEntryFailure } from '../../domain/models/notebook/failures/InvalidNotebookEntryFailure';
import type { StaffMember } from '../../domain/models/staff/StaffMember';
import type { Repository } from '../../domain/ports/Repository';
import type { NotebookService } from '../../domain/services/notebook/NotebookService';
import type { TaskJournal } from '../../domain/services/tasks/TaskJournal';
import { defineTool, type OfficeTool, ToolRefusal } from './OfficeTool';

/** The tool a person proposes what their task taught the floor with: it rides in the review packet until the user decides. */
export function notebookTools(
  notebook: Pick<NotebookService, 'propose'>,
  journal: Pick<TaskJournal, 'get'>,
  staff: Pick<Repository<StaffMember>, 'get'>,
): OfficeTool[] {
  return [
    defineTool({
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
        const task = journal.get(taskId);
        if (!task) return Fail(new ToolRefusal('This task is gone.'));
        const [person] = task.staffId ? await staff.get(task.staffId) : [undefined];
        const [, failure] = await notebook.propose(taskId, input, person?.name);
        if (failure) {
          const why =
            failure instanceof InvalidNotebookEntryFailure ? failure.message : 'The office could not save it.';
          return Fail(new ToolRefusal(`Not proposed: ${why}`));
        }
        return Ok('Proposed. The user keeps, edits or drops it with your work.');
      },
    }),
  ];
}
