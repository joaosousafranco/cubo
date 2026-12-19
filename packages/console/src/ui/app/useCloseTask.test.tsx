import type { OfficeSnapshot, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen } from '@testing-library/react';

import { FakeOfficeClient } from '../../../test/FakeOfficeClient';
import { anAgentType, aSnapshot, aTask } from '../../../test/fixtures';
import { renderWithOffice } from '../../../test/renderWithOffice';
import { canClose, useCloseTask } from './useCloseTask';

function Closer({ task, times = 1 }: { task: TaskView; times?: number }) {
  const { close, closing } = useCloseTask();
  return (
    <button
      type="button"
      disabled={closing}
      onClick={() => {
        for (let time = 0; time < times; time += 1) close(task);
      }}
    >
      Close
    </button>
  );
}

async function close(task: TaskView, snapshot: OfficeSnapshot = aSnapshot({ tasks: [task] })) {
  const { user, client } = renderWithOffice(<Closer task={task} />, { snapshot });
  await user.click(screen.getByRole('button', { name: 'Close' }));
  return client;
}

describe('canClose', () => {
  it.each([
    ['starting', false],
    ['working', false],
    ['waiting', false],
    ['queued', true],
    ['idle', true],
    ['stopped', true],
    ['failed', true],
    ['closed', false],
  ] as const)('says whether a %s task can be closed', (status, closable) => {
    // Act
    const result = canClose(aTask({ status }));

    // Assert
    expect(result).toBe(closable);
  });

  it('never closes the floor director’s desk by hand', () => {
    // Act
    const result = canClose(aTask({ status: 'idle', desk: true }));

    // Assert
    expect(result).toBe(false);
  });
});

describe('useCloseTask', () => {
  it('closes the task of someone who stays on the floor straight away', async () => {
    // Arrange
    const task = aTask({ status: 'idle' });

    // Act
    const client = await close(task);

    // Assert
    expect({ commands: client.commands, dialog: screen.queryByRole('dialog') }).toEqual({
      commands: [{ name: 'tasks.close', input: { taskId: 'task-1' } }],
      dialog: null,
    });
  });

  it('asks first when the person was hired for this task alone', async () => {
    // Arrange
    const task = aTask({ status: 'idle' });
    const snapshot = aSnapshot({ tasks: [task], agentTypes: [anAgentType({ temporary: true })] });

    // Act
    const client = await close(task, snapshot);

    // Assert
    await screen.findByRole('dialog', { name: 'Close “Fix the VAT rounding”?' });
    expect(client.commands).toEqual([]);
  });

  it('asks first when the task works in its own copy', async () => {
    // Arrange
    const copy = { taskId: 'task-1', source: '/work/api', path: '/office/copies/task-1/files' };
    const task = aTask({ status: 'idle', copy });

    // Act
    const client = await close(task);

    // Assert
    await screen.findByRole('dialog', { name: 'Close “Fix the VAT rounding”?' });
    expect(client.commands).toEqual([]);
  });

  it('closes straight away when the task has nobody on it', async () => {
    // Arrange
    const task = aTask({ status: 'queued', staffId: 'nobody' });
    const snapshot = aSnapshot({ tasks: [task], agentTypes: [anAgentType({ temporary: true })] });

    // Act
    const client = await close(task, snapshot);

    // Assert
    expect(client.commands).toEqual([{ name: 'tasks.close', input: { taskId: 'task-1' } }]);
  });

  it('sends one close while the first is on its way, and offers closing again once it answers', async () => {
    // Arrange
    const task = aTask({ status: 'idle' });
    const client = new FakeOfficeClient();
    client.heldCommands.add('tasks.close');
    const { user } = renderWithOffice(<Closer task={task} />, {
      snapshot: aSnapshot({ tasks: [task] }),
      client,
    });
    const button = screen.getByRole('button', { name: 'Close' });

    // Act
    await user.dblClick(button);
    const whileClosing = { sent: [...client.commands], disabled: button.hasAttribute('disabled') };
    await act(async () => client.releaseCommands());

    // Assert
    expect({ whileClosing, after: { disabled: button.hasAttribute('disabled') } }).toEqual({
      whileClosing: {
        sent: [{ name: 'tasks.close', input: { taskId: 'task-1' } }],
        disabled: true,
      },
      after: { disabled: false },
    });
  });

  it('ignores a second close asked before the first answers', async () => {
    // Arrange
    const task = aTask({ status: 'idle' });
    const client = new FakeOfficeClient();
    client.heldCommands.add('tasks.close');
    const { user } = renderWithOffice(<Closer task={task} times={2} />, {
      snapshot: aSnapshot({ tasks: [task] }),
      client,
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // Assert
    expect(client.commands).toEqual([{ name: 'tasks.close', input: { taskId: 'task-1' } }]);
  });
});
