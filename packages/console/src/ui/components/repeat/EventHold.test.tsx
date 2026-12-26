import { Fail } from '@jsfsi-core/ts-crossplatform';
import { screen } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { EventHold } from './EventHold';

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

describe('EventHold', () => {
  it('says nothing about a task that ran no event round, or is closed', () => {
    // Act
    renderWithOffice(<EventHold task={aTask({ status: 'idle' })} />);
    renderWithOffice(<EventHold task={aTask({ status: 'closed', eventRound: true })} />);

    // Assert
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('says the task stays careful, and asks before it starts the task fresh', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderWithOffice(
      <EventHold task={aTask({ status: 'idle', eventRound: true })} />,
      { client },
    );
    const said = screen.getByRole('region', { name: 'Careful mode' }).textContent;
    await user.click(screen.getByRole('button', { name: 'Start fresh' }));
    await user.click(screen.getByRole('button', { name: 'Keep it' }));
    const kept = sent(client);
    await user.click(screen.getByRole('button', { name: 'Start fresh' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Start fresh and forget' }));

    // Assert
    expect({ said, kept, sent: sent(client), asking: screen.queryByRole('group') }).toEqual({
      said: expect.stringContaining('stays in careful mode'),
      kept: [],
      sent: [['tasks.startFresh', { taskId: 'task-1' }]],
      asking: null,
    });
  });

  it('asks no more once the answer is in, even when refused', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['tasks.startFresh'] = Fail(
      new OfficeFailure({ name: 'InvalidFreshStartFailure', message: 'No.' }),
    );
    const { user } = renderWithOffice(
      <EventHold task={aTask({ status: 'idle', eventRound: true })} />,
      { client },
    );
    await user.click(screen.getByRole('button', { name: 'Start fresh' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Start fresh and forget' }));

    // Assert
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('waits for the task to stop working', () => {
    // Act
    renderWithOffice(<EventHold task={aTask({ status: 'working', eventRound: true })} />);

    // Assert
    const button = screen.getByRole('button', { name: 'Start fresh' });
    expect([button.hasAttribute('disabled'), button.title]).toEqual([true, 'Stop the task first']);
  });
});
