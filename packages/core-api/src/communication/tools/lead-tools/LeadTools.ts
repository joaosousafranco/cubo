import { Fail, isFailure, Ok } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

import { InvalidTaskTransitionFailure } from '../../../domain/models/InvalidTaskTransitionFailure';
import { BLOCKED_REASONS } from '../../../domain/models/LeadWatch';
import { NotALeadTaskFailure } from '../../../domain/models/NotALeadTaskFailure';
import { NotFloorDirectorFailure } from '../../../domain/models/NotFloorDirectorFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskCards } from '../../../domain/models/TaskCard';
import type {
  FloorTasksView,
  FloorTaskView,
} from '../../../domain/services/floor-director/FloorDirector';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDirector } from '../../../domain/services/floor-director/FloorDirector';
import { type OfficeTool, ToolRefusal } from '../office-tool/OfficeTool';
import { ToolFamily } from '../tool-family/ToolFamily';

/** The tools the floor director watches over the floor with. Everyone sees them; only the director may use them. */
@Injectable()
export class LeadTools extends ToolFamily {
  constructor(
    private readonly director: FloorDirector,
    private readonly taskCards: TaskCards,
  ) {
    super();
  }

  /** The floor's open tasks, as the `floor_tasks` tool tells them to the director. */
  describeTasks(view: FloorTasksView): string {
    const heading = `Tasks on the floor "${view.floorName}" (you, ${view.director}, are its director):`;
    if (view.tasks.length === 0) return `${heading}\nNo task is open on the floor now.`;
    return [heading, ...view.tasks.map((task) => this.describeTask(task))].join('\n');
  }

  tools(): OfficeTool[] {
    return [
      this.define({
        name: 'floor_tasks',
        description:
          "For the floor director only: the floor's open tasks, each as a short card (title, status, who works on it, " +
          'its goal, where it is heading and the files it touched), whether it looks blocked and the questions waiting ' +
          'on the user. Sub-tasks are listed with their parent.',
        input: z.object({}),
        run: async ({ taskId }) => {
          const [view, failure] = await this.director.tasks(taskId);
          return failure
            ? Fail(new ToolRefusal(this.refusalOf(failure)))
            : Ok(this.describeTasks(view));
        },
      }),
      this.define({
        name: 'floor_message',
        description:
          "For the floor director only: send a message to the person working on one of the floor's open tasks, sub-tasks " +
          'included, to help them, settle an overlap or pass on what the user said (say that it comes from the user). ' +
          'It goes now when they are free and waits in their queue while they work. Not for your own desk.',
        input: z.object({
          taskId: z.string().describe('The task, as floor_tasks shows it.'),
          message: z.string().describe('What to tell them.'),
        }),
        run: async ({ taskId }, input) => {
          const [task, failure] = await this.director.message(taskId, input.taskId, input.message);
          return failure
            ? Fail(new ToolRefusal(`Not sent: ${this.refusalOf(failure)}`))
            : Ok(`Sent to "${task.title}".`);
        },
      }),
      this.define({
        name: 'floor_task_start',
        description:
          'For the floor director only: start a new task for the user from what they asked. The office reads it, picks ' +
          'the right person and starts it. Use it for new work; for input to a task already open, use floor_message.',
        input: z.object({
          prompt: z.string().describe("The user's request, with what the person needs to start."),
        }),
        run: async ({ taskId }, input) => {
          const [task, failure] = await this.director.startTask(taskId, input.prompt);
          return failure
            ? Fail(new ToolRefusal(`Not started: ${this.refusalOf(failure)}`))
            : Ok(
                `Started task ${task.id} "${task.title}" for the user. The office may still be placing it with the ` +
                  'right person, and its title may change; see floor_tasks.',
              );
        },
      }),
      this.define({
        name: 'leads_restart',
        description:
          'For the floor director only: restart a lead task that failed or was stopped, where it left off, with its ' +
          'stopped sub-tasks.',
        input: z.object({ taskId: z.string().describe('The lead task, as floor_tasks shows it.') }),
        run: async ({ taskId }, input) => {
          const [task, failure] = await this.director.restart(taskId, input.taskId);
          return failure
            ? Fail(new ToolRefusal(`Not restarted: ${this.refusalOf(failure)}`))
            : Ok(`Restarted "${task.title}".`);
        },
      }),
    ];
  }

  private describeTask({ card, blocked, waiting }: FloorTaskView): string {
    const [first, ...rest] = this.taskCards.describe(card).split('\n');
    const origin = card.parentTaskId ? ` (a sub-task of ${card.parentTaskId})` : '';
    const details = [
      blocked ? `looks blocked: ${BLOCKED_REASONS[blocked]}` : '',
      waiting > 0 ? `${waiting} question(s) waiting on the user` : '',
    ].filter(Boolean);
    return [
      `- ${card.taskId}${origin}: ${first}`,
      ...rest.map((line) => `  ${line}`),
      ...(details.length > 0 ? [`  ${details.join('; ')}`] : []),
    ].join('\n');
  }

  /** Why the office refused the director, in words the agent reads. */
  private refusalOf(failure: unknown): string {
    if (isFailure(NotFloorDirectorFailure)(failure))
      return 'Only the floor director may use this tool.';
    if (isFailure(NotALeadTaskFailure)(failure)) {
      return `"${failure.taskId}" is not an open task of this floor you can use this on. Use floor_tasks for their ids.`;
    }
    if (isFailure(InvalidTaskTransitionFailure)(failure)) {
      return `The task is ${failure.status}: it cannot ${failure.action}.`;
    }
    return 'The office could not do it. Try again later.';
  }
}
