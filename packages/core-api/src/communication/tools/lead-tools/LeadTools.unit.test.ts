import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aTask } from '../../../../test/builders';
import { InvalidTaskTransitionFailure } from '../../../domain/models/InvalidTaskTransitionFailure';
import { NotALeadTaskFailure } from '../../../domain/models/NotALeadTaskFailure';
import { NotFloorDirectorFailure } from '../../../domain/models/NotFloorDirectorFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { type TaskCard, TaskCards } from '../../../domain/models/TaskCard';
import type { FloorDirector } from '../../../domain/services/floor-director/FloorDirector';
import { LeadTools } from './LeadTools';

const LEAD = aTask({ id: 'lead-1', title: 'Fix the bug', status: 'failed' });

const card = (overrides: Partial<TaskCard>): TaskCard => ({
  taskId: 'lead-1',
  title: 'Fix the bug',
  status: 'failed',
  rootTaskId: 'lead-1',
  runMode: 'manual',
  person: 'Rita',
  type: 'software-engineer',
  goal: 'Fix the bug',
  direction: [],
  files: [],
  requirements: [],
  ...overrides,
});

function setup(director: Partial<FloorDirector> = {}) {
  const [tasks, message, start, restart] = new LeadTools(
    mock<FloorDirector>({
      tasks: async () =>
        Ok({
          floorName: 'orders-api',
          director: 'Dora',
          tasks: [
            {
              card: card({ direction: ['Reproduce it'], files: ['a.ts'] }),
              blocked: 'failed',
              waiting: 2,
            },
            {
              card: card({
                taskId: 'part',
                title: 'Test it',
                status: 'working',
                parentTaskId: 'lead-1',
                person: 'Rui',
                type: 'tester',
                goal: 'Test it',
              }),
              waiting: 0,
            },
          ],
        }),
      message: async () => Ok(LEAD),
      startTask: async () => Ok(aTask({ id: 'new-task', title: 'Fix the login' })),
      restart: async () => Ok(LEAD),
      ...director,
    }),
    new TaskCards(),
  ).tools();
  return { tasks: tasks!, message: message!, start: start!, restart: restart! };
}

describe('LeadTools', () => {
  describe('happy path', () => {
    it('names the director’s tools', () => {
      // Arrange
      const { tasks, message, start, restart } = setup();

      // Act
      const names = [tasks, message, start, restart].map((tool) => tool.name);

      // Assert
      expect(names).toEqual(['floor_tasks', 'floor_message', 'floor_task_start', 'leads_restart']);
    });

    it('lists the floor’s tasks as cards for the director', async () => {
      // Arrange
      const { tasks } = setup();
      const empty = setup({
        tasks: async () => Ok({ floorName: 'orders-api', director: 'Dora', tasks: [] }),
      });

      // Act
      const replies = [
        await tasks.call({ taskId: 'desk' }, {}),
        await empty.tasks.call({ taskId: 'desk' }, {}),
      ];

      // Assert
      expect(replies).toEqual([
        {
          text:
            'Tasks on the floor "orders-api" (you, Dora, are its director):\n' +
            '- lead-1: Fix the bug [failed] (Rita, software-engineer)\n' +
            '  Goal: Fix the bug\n' +
            '  Direction: Reproduce it\n' +
            '  Files: a.ts\n' +
            '  looks blocked: the task failed; 2 question(s) waiting on the user\n' +
            '- part (a sub-task of lead-1): Test it [working] (Rui, tester)\n' +
            '  Goal: Test it',
          isError: false,
        },
        {
          text: 'Tasks on the floor "orders-api" (you, Dora, are its director):\nNo task is open on the floor now.',
          isError: false,
        },
      ]);
    });

    it('messages a task, starts work for the user and restarts a lead', async () => {
      // Arrange
      const { message, start, restart } = setup();

      // Act
      const replies = [
        await message.call(
          { taskId: 'desk' },
          { taskId: 'lead-1', message: 'The user says: try the staging data.' },
        ),
        await start.call({ taskId: 'desk' }, { prompt: 'Fix the login' }),
        await restart.call({ taskId: 'desk' }, { taskId: 'lead-1' }),
      ];

      // Assert
      expect(replies).toEqual([
        { text: 'Sent to "Fix the bug".', isError: false },
        {
          text:
            'Started task new-task "Fix the login" for the user. The office may still be placing it with the ' +
            'right person, and its title may change; see floor_tasks.',
          isError: false,
        },
        { text: 'Restarted "Fix the bug".', isError: false },
      ]);
    });
  });

  describe('error handling', () => {
    it('says why the office refused', async () => {
      // Arrange
      const { tasks, message, start, restart } = setup({
        tasks: async () => Fail(new NotFloorDirectorFailure('task-1')),
        message: async () => Fail(new NotALeadTaskFailure('desk')),
        startTask: async () => Fail(new NotFloorDirectorFailure('task-1')),
        restart: async () => Fail(new InvalidTaskTransitionFailure('lead-2', 'working', 'restart')),
      });
      const broken = setup({
        message: async () => Fail(new StorageFailure('disk')),
        startTask: async () => Fail(new StorageFailure('disk')),
      });

      // Act
      const replies = [
        await tasks.call({ taskId: 'task-1' }, {}),
        await message.call({ taskId: 'desk' }, { taskId: 'desk', message: 'Hi' }),
        await start.call({ taskId: 'task-1' }, { prompt: 'Do it' }),
        await restart.call({ taskId: 'desk' }, { taskId: 'lead-2' }),
        await broken.message.call({ taskId: 'desk' }, { taskId: 'lead-1', message: 'Hi' }),
        await broken.start.call({ taskId: 'desk' }, { prompt: 'Do it' }),
      ];

      // Assert
      expect(replies.map(({ text }) => text)).toEqual([
        'Only the floor director may use this tool.',
        'Not sent: "desk" is not an open task of this floor you can use this on. Use floor_tasks for their ids.',
        'Not started: Only the floor director may use this tool.',
        'Not restarted: The task is working: it cannot restart.',
        'Not sent: The office could not do it. Try again later.',
        'Not started: The office could not do it. Try again later.',
      ]);
    });
  });
});
