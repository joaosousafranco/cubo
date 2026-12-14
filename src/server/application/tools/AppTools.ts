import { isAbsolute, join } from 'node:path';

import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { availableOn, stateOn } from '../../domain/models/app/App';
import { AppFolderFailure } from '../../domain/models/app/failures/AppFolderFailure';
import { InvalidAppFailure } from '../../domain/models/app/failures/InvalidAppFailure';
import type { AppsService } from '../../domain/services/apps/AppsService';
import type { TaskJournal } from '../../domain/services/tasks/TaskJournal';
import { defineTool, type OfficeTool, ToolRefusal } from './OfficeTool';
import type { TerminalAccess } from './TerminalTools';

/** How much of an app's state the list shows. */
const MAX_LISTED_STATE = 2000;

/**
 * The tools a person uses the floor's apps with: what each app is, its commands and its state, and a run of one of its
 * commands, with no model. Only apps the user lets people use, and only the commands the user switched on. And the tool
 * that puts an app a person made on the floor.
 */
export function appTools(
  apps: Pick<AppsService, 'list' | 'run' | 'put'>,
  journal: Pick<TaskJournal, 'get'>,
  seats: Pick<TerminalAccess, 'seat'>,
): OfficeTool[] {
  const floorOf = (taskId: string) => journal.get(taskId)?.floorId;
  const usable = (floorId: string | undefined) =>
    floorId === undefined ? [] : apps.list().filter((app) => availableOn(app, floorId) && app.grants.tools);
  return [
    defineTool({
      name: 'apps_list',
      description:
        "Lists the apps of your floor you may use: what each is for, its commands (each runs one of the project's own " +
        'shell commands) and its state now.',
      input: z.object({}),
      run: async ({ taskId }) => {
        const floorId = floorOf(taskId);
        const listed = usable(floorId);
        if (floorId === undefined || listed.length === 0) return Ok('There are no apps on your floor you may use.');
        return Ok(
          listed
            .map((app) =>
              [
                `## ${app.title} (${app.name}): ${app.description}`,
                ...app.commands
                  .filter((command) => app.grants.commands.includes(command.name))
                  .map((command) => `- ${command.name}: ${command.title}, runs \`${command.run}\``),
                ...stateLines(stateOn(app, floorId)),
              ].join('\n'),
            )
            .join('\n\n'),
        );
      },
    }),
    defineTool({
      name: 'apps_run',
      description:
        "Runs a command of one of your floor's apps in the floor's folder and gives back what it printed. Use the names " +
        'apps_list gives.',
      input: z.object({
        app: z.string().describe('The app’s name, as apps_list gives it.'),
        command: z.string().describe('The command’s name, as apps_list gives it.'),
      }),
      run: async ({ taskId }, { app: name, command }) => {
        const floorId = floorOf(taskId);
        const app = usable(floorId).find((each) => each.name === name);
        if (!app) return Fail(new ToolRefusal(`There is no app ${name} on your floor you may use.`));
        const [run, failure] = await apps.run(app.id, command, 'tool', floorId);
        if (failure) {
          return Fail(
            new ToolRefusal(failure instanceof InvalidAppFailure ? failure.message : 'The office could not run it.'),
          );
        }
        return run.ok ? Ok(run.output || 'It printed nothing.') : Fail(new ToolRefusal(run.output));
      },
    }),
    defineTool({
      name: 'apps_install',
      description:
        'Puts an app you made on your floor, or on every floor, from its folder with its APP.md and its page; when ' +
        'your floor has an app of that name already, updates it from the folder. Says what is wrong with the APP.md, ' +
        'if anything.',
      input: z.object({
        folder: z.string().min(1).describe('The app’s folder: a full path, or a path in your working folder.'),
        global: z
          .boolean()
          .optional()
          .describe('On every floor: for an app the user asked to be global, written in their apps folder.'),
      }),
      run: async ({ taskId }, { folder, global }) => {
        const seat = await seats.seat(taskId);
        if (!seat) return Fail(new ToolRefusal('Your task has no floor.'));
        const [app, failure] = await apps.put(
          seat.floorId,
          isAbsolute(folder) ? folder : join(seat.cwd, folder),
          global === true,
        );
        if (failure) {
          return Fail(
            new ToolRefusal(
              failure instanceof InvalidAppFailure || failure instanceof AppFolderFailure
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

const stateLines = (state: string | undefined) => (state ? [`State now:\n${state.slice(0, MAX_LISTED_STATE)}`] : []);
