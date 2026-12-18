import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { PRESET_LEVELS } from '@cubo/contract/kernel/Autonomy';
import { Fail } from '@jsfsi-core/ts-crossplatform';
import { screen, waitFor, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, anAgentType, aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { AgentTypesTab } from './AgentTypesTab';

const DAY = 24 * 60 * 60 * 1000;
let ids = 0;

function ended(daysAgo: number, overrides: Partial<TaskView> = {}): TaskView {
  ids += 1;
  return aTask({
    id: `task-${ids}`,
    status: 'closed',
    outcome: 'delivered',
    closedAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
    tokens: 120_000,
    ...overrides,
  });
}

const careful = aFloor({
  autonomy: { preset: 'careful', levels: PRESET_LEVELS.careful, planFirst: false },
});

function renderTypes(
  tasks: readonly TaskView[],
  client = new FakeOfficeClient(),
  floors = [careful],
) {
  const rendered = renderWithOffice(<AgentTypesTab />, {
    client,
    snapshot: aSnapshot({
      floors,
      agentTypes: [
        anAgentType({ model: 'tier:pro' }),
        anAgentType({ id: 'tester', title: 'Tester' }),
        anAgentType({ id: 'writer', title: 'Writer' }),
      ],
      tasks: [...tasks],
    }),
  });
  return { ...rendered, client };
}

const recordOf = (type: string) =>
  within(screen.getByRole('generic', { name: type })).getByRole('region', { name: 'Track record' });

/** The commands the user's actions sent: the page's own read of the floor's folder left out. */
const acted = (client: FakeOfficeClient) =>
  client.commands.filter((command) => command.name !== 'agentTypes.folder');

describe('TrackRecordPanel', () => {
  it('shows each type’s facts with how they moved, and says when nothing ended or nothing ended lately', () => {
    // Arrange
    const tasks = [
      ...[1, 2, 3].map((day) => ended(day)),
      ended(4, { outcome: 'dropped', reviewRounds: 2, touches: 2 }),
      ...[31, 32, 33].map((day) => ended(day, { outcome: 'dropped', reviewRounds: 1, touches: 1 })),
      ended(40, { agentTypeId: 'tester' }),
    ];

    // Act
    renderTypes(tasks);
    const developer = recordOf('Software Engineer');

    // Assert
    expect({
      facts: within(developer)
        .getAllByRole('definition')
        .map((value) => value.textContent),
      marks: ['Better than the 30 days before', 'About the same as the 30 days before'].map(
        (mark) => within(developer).queryAllByLabelText(mark).length,
      ),
      tester: recordOf('Tester').textContent,
      writer: recordOf('Writer').textContent,
    }).toEqual({
      facts: ['3 of 4', '0.5 a task', '160K', '3 of 4'],
      marks: [3, 0],
      tester: 'Track recordNone of its work ended in the last 30 days.',
      writer: 'Track recordNone of its work has ended yet.',
    });
  });

  it('suggests a step up the dial on a floor and a lighter tier, lets one go and makes the other', async () => {
    // Arrange
    const tasks = [1, 2, 3, 4, 5].map((day) => ended(day));
    const { user, client } = renderTypes(tasks);
    const office = within(recordOf('Software Engineer')).getAllByRole('listitem').length;
    await user.selectOptions(screen.getByLabelText('Track record for'), 'floor-1');
    const developer = recordOf('Software Engineer');
    const shown = within(developer)
      .getAllByRole('listitem')
      .map((item) => item.querySelector('.font-medium')?.textContent);

    // Act
    await user.click(within(developer).getAllByRole('button', { name: 'Not now' })[0]!);
    await user.click(within(developer).getByRole('button', { name: 'Make the change' }));
    await user.selectOptions(screen.getByLabelText('Track record for'), '');

    // Assert
    expect({
      office,
      shown,
      sent: acted(client),
      left: within(recordOf('Software Engineer')).queryAllByRole('listitem'),
    }).toEqual({
      office: 1,
      shown: [
        'Every Software Engineer on orders-api could work on Balanced instead of Careful.',
        'Every Software Engineer could run on the Standard tier instead of Pro.',
      ],
      sent: [
        {
          name: 'agentTypes.setModel',
          input: { agentTypeId: 'software-engineer', model: 'tier:standard' },
        },
      ],
      left: [],
    });
  });

  it('keeps a suggestion whose change did not go through, and says why a step down', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['floors.setTypeDial'] = Fail(
      new OfficeFailure({ name: 'StorageFailure', message: 'Full.' }),
    );
    const tasks = [1, 2, 3, 4, 5].map((day) => ended(day, { outcome: 'dropped', touches: 1 }));
    const { user } = renderTypes(tasks, client, [
      aFloor({ typeDials: { 'software-engineer': 'balanced' } }),
    ]);
    await user.selectOptions(screen.getByLabelText('Track record for'), 'floor-1');

    const button = within(recordOf('Software Engineer')).getByRole('button', {
      name: 'Make the change',
    });

    // Act
    await user.click(button);
    await waitFor(() => expect(acted(client)).toHaveLength(1));
    await waitFor(() => expect(button).toBeEnabled());

    // Assert
    expect(within(recordOf('Software Engineer')).getByRole('listitem').textContent).toContain(
      'Every Software Engineer on orders-api could work on Careful instead of Balanced. Less than half of its work was delivered the first time.',
    );
  });

  it('says when a type works on a preset of its own on the floor, and puts it back on the floor’s dial', async () => {
    // Arrange
    const { user, client } = renderTypes([], new FakeOfficeClient(), [
      aFloor({ typeDials: { tester: 'autopilot' } }),
    ]);
    await user.selectOptions(screen.getByLabelText('Track record for'), 'floor-1');
    const said = within(recordOf('Tester')).getByText(/every Tester works on/).textContent;

    // Act
    await user.click(
      within(recordOf('Tester')).getByRole('button', { name: 'Back to the floor’s dial' }),
    );

    // Assert
    expect({ said, sent: acted(client) }).toEqual({
      said: 'On orders-api, every Tester works on Autopilot, whatever the floor’s dial says.',
      sent: [
        {
          name: 'floors.setTypeDial',
          input: { floorId: 'floor-1', agentTypeId: 'tester', preset: null },
        },
      ],
    });
  });
});
