import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { aTask } from '../../../../test/builders';
import { InvalidTaskTransitionFailure } from '../../../domain/models/InvalidTaskTransitionFailure';
import { NotALeadTaskFailure } from '../../../domain/models/NotALeadTaskFailure';
import { NotFloorDirectorFailure } from '../../../domain/models/NotFloorDirectorFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import type { FloorDirector } from '../../../domain/services/floor-director/FloorDirector';
import { LeadTools } from './LeadTools';

const LEAD = aTask({
  id: 'lead-1',
  status: 'failed',
  failure: { reason: 'turn', message: 'No answer.' },
  needsReply: [{ text: 'Which one?', options: [] }],
});

function setup(director: Partial<FloorDirector> = {}) {
  const [list, message, restart] = new LeadTools(
    mock<FloorDirector>({
      leads: async () =>
        Ok({
          floorName: 'orders-api',
          director: 'Dora',
          leads: [
            {
              task: LEAD,
              person: 'Rita',
              parts: [aTask({ id: 'part', title: 'Test it', status: 'working' })],
              blocked: 'failed',
            },
            {
              task: aTask({ id: 'lead-2', title: 'Ship it', status: 'working' }),
              person: 'Rui',
              parts: [],
            },
          ],
        }),
      message: async () => Ok(LEAD),
      restart: async () => Ok(LEAD),
      ...director,
    }),
  ).tools();
  return { list: list!, message: message!, restart: restart! };
}

describe('LeadTools', () => {
  it('lists the floor’s leads for the director', async () => {
    // Arrange
    const { list } = setup();
    const empty = setup({
      leads: async () => Ok({ floorName: 'orders-api', director: 'Dora', leads: [] }),
    });

    // Act
    const replies = [
      await list.call({ taskId: 'desk' }, {}),
      await empty.list.call({ taskId: 'desk' }, {}),
    ];

    // Assert
    expect(replies).toEqual([
      {
        text:
          'Leads on the floor "orders-api" (you, Dora, are its director):\n' +
          '- lead-1 "Fix the bug": Rita (software-engineer), failed; looks blocked: the task failed; failure: No answer.; ' +
          '1 question(s) waiting on the user; sub-tasks: Test it (working)\n' +
          '- lead-2 "Ship it": Rui (software-engineer), working',
        isError: false,
      },
      {
        text: 'Leads on the floor "orders-api" (you, Dora, are its director):\nNo lead works on the floor now.',
        isError: false,
      },
    ]);
  });

  it('messages and restarts a lead', async () => {
    // Arrange
    const { message, restart } = setup();

    // Act
    const replies = [
      await message.call(
        { taskId: 'desk' },
        { taskId: 'lead-1', message: 'Try the staging data.' },
      ),
      await restart.call({ taskId: 'desk' }, { taskId: 'lead-1' }),
    ];

    // Assert
    expect(replies).toEqual([
      { text: 'Sent to the lead of "Fix the bug".', isError: false },
      { text: 'Restarted "Fix the bug".', isError: false },
    ]);
  });

  it('says why the office refused', async () => {
    // Arrange
    const { list, message, restart } = setup({
      leads: async () => Fail(new NotFloorDirectorFailure('task-1')),
      message: async () => Fail(new NotALeadTaskFailure('part')),
      restart: async () => Fail(new InvalidTaskTransitionFailure('lead-2', 'working', 'restart')),
    });
    const broken = setup({ message: async () => Fail(new StorageFailure('disk')) });

    // Act
    const replies = [
      await list.call({ taskId: 'task-1' }, {}),
      await message.call({ taskId: 'desk' }, { taskId: 'part', message: 'Hi' }),
      await restart.call({ taskId: 'desk' }, { taskId: 'lead-2' }),
      await broken.message.call({ taskId: 'desk' }, { taskId: 'lead-1', message: 'Hi' }),
    ];

    // Assert
    expect(replies.map(({ text }) => text)).toEqual([
      'Only the floor director may use this tool.',
      'Not sent: "part" is not an open lead task of this floor. Use leads_list for their ids.',
      'Not restarted: The task is working: it cannot restart.',
      'Not sent: The office could not do it. Try again later.',
    ]);
  });
});
