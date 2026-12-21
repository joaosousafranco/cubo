import { screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { QueuedMessages } from './QueuedMessages';

const render = (task: ReturnType<typeof aTask>, client = new FakeOfficeClient()) =>
  renderWithOffice(<QueuedMessages task={task} personName="Ada" />, {
    client,
    snapshot: aSnapshot({ tasks: [task] }),
  });

describe('QueuedMessages', () => {
  it('shows nothing when no message waits', () => {
    // Act
    const { container } = render(aTask({ status: 'idle', queuedMessages: [] }));

    // Assert
    expect(container).toBeEmptyDOMElement();
  });

  it('lists each message with why it waits while the person works', () => {
    // Act
    render(aTask({ status: 'working', queuedMessages: ['and the tests', 'and the docs'] }));

    // Assert
    const rows = within(screen.getByRole('list', { name: 'Queued messages' })).getAllByRole(
      'listitem',
    );
    expect(rows.map((row) => row.textContent)).toEqual([
      'and the testsQueued · Goes when Ada finishes this turn',
      'and the docsQueued · Goes when Ada finishes this turn',
    ]);
  });

  it('says the office is at its limit while the task is idle', () => {
    // Act
    render(aTask({ status: 'idle', queuedMessages: ['and the docs'] }));

    // Assert
    expect(
      screen.getByText('Queued · Waiting for a free place: the office is at its limit'),
    ).toBeDefined();
  });

  it('cancels the message of its row, by place and text', async () => {
    // Arrange
    const { user, client } = render(
      aTask({ status: 'working', queuedMessages: ['same', 'other', 'same'] }),
    );

    // Act
    const buttons = screen.getAllByRole('button', { name: 'Cancel queued message' });
    await user.click(buttons[2]!);

    // Assert
    expect(client.commands).toEqual([
      { name: 'tasks.unqueue', input: { taskId: 'task-1', index: 2, text: 'same' } },
    ]);
  });
});
