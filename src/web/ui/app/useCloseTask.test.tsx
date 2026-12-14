import { screen } from '@testing-library/react';

import type { OfficeSnapshot, TaskView } from '#shared/contract/OfficeSnapshot';

import { anAgentType, aSnapshot, aTask } from '../../test/fixtures';
import { renderWithOffice } from '../../test/renderWithOffice';
import { canClose, useCloseTask } from './useCloseTask';

function Closer({ task }: { task: TaskView }) {
  const close = useCloseTask();
  return (
    <button type="button" onClick={() => close(task)}>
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
});
