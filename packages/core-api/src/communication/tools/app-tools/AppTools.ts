import { isAbsolute, join } from 'node:path';
import { APP_INPUT_VARIABLE, MAX_APP_INPUT } from '@cubo/contract/kernel/Apps';
import { Fail, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AppFolderFailure } from '../../../domain/models/AppFolderFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppRules } from '../../../domain/models/AppRules';
import { InvalidAppFailure } from '../../../domain/models/InvalidAppFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AppsService } from '../../../domain/services/apps-service/AppsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskTerminalAccess } from '../../../domain/services/task-terminal-access/TaskTerminalAccess';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/** How much of an app's state the list shows. */
const MAX_LISTED_STATE = 2000;

/**
 * The tools a person uses the floor's apps with: what each app is, its commands and its state, and a run of one of its
 * commands, with no model. Only apps the user lets people use, and only the commands the user switched on. And the tool
 * that puts an app a person made on the floor.
 */
@Injectable()
export class AppTools extends ToolFamily {
  constructor(
    private readonly apps: AppsService,
    private readonly journal: TaskJournal,
    private readonly seats: TaskTerminalAccess,
    private readonly appRules: AppRules,
  ) {
    super();
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'apps_list',
        description:
          "Lists the apps of your floor you may use: what each is for, its commands (each runs one of the project's own " +
          'shell commands) and its state now.',
        input: z.object({}),
        run: async ({ taskId }) => {
          const floorId = this.floorOf(taskId);
          const listed = this.usable(floorId);
          if (floorId === undefined || listed.length === 0)
            return Ok('There are no apps on your floor you may use.');
          return Ok(
            listed
              .map((app) =>
                [
                  `## ${app.title} (${app.name}): ${app.description}`,
                  ...app.commands
                    .filter((command) => app.grants.commands.includes(command.name))
                    .map(
                      (command) => `- ${command.name}: ${command.title}, runs \`${command.run}\``,
                    ),
                  ...this.stateLines(this.appRules.stateOn(app, floorId)),
                ].join('\n'),
              )
              .join('\n\n'),
          );
        },
      }),
      this.define({
        name: 'apps_run',
        description:
          "Runs a command of one of your floor's apps in the floor's folder and gives back what it printed. Use the names " +
          'apps_list gives.',
        input: z.object({
          app: z.string().describe('The app’s name, as apps_list gives it.'),
          command: z.string().describe('The command’s name, as apps_list gives it.'),
          input: z
            .string()
            .max(MAX_APP_INPUT)
            .optional()
            .describe(
              `What its page would give it, e.g. a card's id: the command reads it from the env var ${APP_INPUT_VARIABLE}; at most ${MAX_APP_INPUT} characters.`,
            ),
        }),
        run: async ({ taskId }, { app: name, command, input }) => {
          const floorId = this.floorOf(taskId);
          const app = this.usable(floorId).find((each) => each.name === name);
          if (!app)
            return Fail(new ToolRefusal(`There is no app ${name} on your floor you may use.`));
          const [run, failure] = await this.apps.run(
            app.id,
            command,
            'tool',
            floorId,
            input,
            this.journal.get(taskId)?.agentTypeId,
          );
          if (failure) {
            return Fail(
              new ToolRefusal(
                isFailure(InvalidAppFailure)(failure)
                  ? failure.message
                  : 'The office could not run it.',
              ),
            );
          }
          if (!run.ok) return Fail(new ToolRefusal(run.output));
          const printed = run.output || 'It printed nothing.';
          return Ok(run.note ? `${printed}\n\n${this.appRules.noteText(run.note)}` : printed);
        },
      }),
      this.define({
        name: 'apps_install',
        description:
          'Puts an app you made on your floor, or on every floor, from its folder with its APP.md and its page; when ' +
          'your floor has an app of that name already, updates it from the folder. Says what is wrong with the APP.md, ' +
          'if anything.',
        input: z.object({
          folder: z
            .string()
            .min(1)
            .describe('The app’s folder: a full path, or a path in your working folder.'),
          global: z
            .boolean()
            .optional()
            .describe(
              'On every floor: for an app the user asked to be global, written in their apps folder.',
            ),
        }),
        run: async ({ taskId }, { folder, global }) => {
          const seat = await this.seats.seat(taskId);
          if (!seat) return Fail(new ToolRefusal('Your task has no floor.'));
          const [app, failure] = await this.apps.put(
            seat.floorId,
            isAbsolute(folder) ? folder : join(seat.cwd, folder),
            global === true,
          );
          if (failure) {
            return Fail(
              new ToolRefusal(
                isFailure(InvalidAppFailure)(failure) || isFailure(AppFolderFailure)(failure)
                  ? failure.message
                  : 'The office could not put it on the floor.',
              ),
            );
          }
          return Ok(
            `${app.title} (${app.name}) is on ${app.global ? 'every floor' : 'the floor'}. The user switches on what it ` +
              'may do in Library › Apps; call apps_install again to update it.',
          );
        },
      }),
    ];
  }

  private floorOf(taskId: string): string | undefined {
    return this.journal.get(taskId)?.floorId;
  }

  private usable(floorId: string | undefined) {
    return floorId === undefined
      ? []
      : this.apps
          .list()
          .filter((app) => this.appRules.availableOn(app, floorId) && app.grants.tools);
  }

  private stateLines(state: string | undefined): string[] {
    return state ? [`State now:\n${state.slice(0, MAX_LISTED_STATE)}`] : [];
  }
}
