import { CAPABILITY_NAME_MAX } from '@cubo/contract/kernel/Spec';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecService } from '../../../domain/services/spec-service/SpecService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/** The tool a person reads their floor's spec with: what the floor's product does, as the user keeps it. */
@Injectable()
export class SpecTools extends ToolFamily {
  constructor(
    private readonly spec: SpecService,
    private readonly journal: TaskJournal,
  ) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'spec_read',
        description:
          "Reads the floor's spec: what the floor's product does, as capabilities with requirements and scenarios. " +
          'Without a capability it answers the index your task started with; with one, by its name or id, it answers ' +
          'that capability in full, each requirement with its scenarios. Read the capabilities your work touches ' +
          'before you change them.',
        input: z.object({
          capability: z
            .string()
            .max(CAPABILITY_NAME_MAX)
            .optional()
            .describe(
              "A capability's name or id, as the index names it; leave it out for the index.",
            ),
        }),
        run: async ({ taskId }, { capability }) => {
          const task = this.journal.get(taskId);
          if (!task) return Fail(new ToolRefusal('This task is gone.'));
          const [text, notFound] = this.spec.read(task.floorId, capability);
          if (notFound) {
            const names = this.spec.keptNames(task.floorId);
            return Fail(
              new ToolRefusal(
                names
                  ? `The floor's spec has no capability "${notFound.capabilityId}". It has: ${names}.`
                  : `The floor's spec has no capability "${notFound.capabilityId}": it has none yet.`,
              ),
            );
          }
          return Ok(text);
        },
      }),
    ];
  }
}
