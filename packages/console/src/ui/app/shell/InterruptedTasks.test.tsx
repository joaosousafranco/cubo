import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen, within } from '@testing-library/react';

import { aPerson, aSnapshot, aTask, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { InterruptedTasks, interruptedTasks } from './InterruptedTasks';

const LATER = '2026-12-11T11:00:00.000Z';

const SNAPSHOT = aSnapshot({
  staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Grace' })],
  tasks: [
    aTask({
      id: 'task-1',
      title: 'Fix the VAT rounding',
      status: 'stopped',
      interruptedAt: LATER,
      updatedAt: LATER,
    }),
    aTask({
      id: 'task-2',
      staffId: 'staff-2',
      title: 'Test the cart',
      status: 'stopped',
      interruptedAt: NOW,
    }),
    aTask({ id: 'task-3', title: 'Paused by you', status: 'stopped' }),
    aTask({
      id: 'task-4',
      staffId: undefined,
      title: 'Write the notes',
      status: 'stopped',
      interruptedAt: LATER,
      updatedAt: LATER,
    }),
  ],
});

const rows = () =>
  within(screen.getByRole('list', { name: 'Tasks to restart' }))
    .getAllByRole('listitem')
    .map((row) => row.querySelector('span')?.textContent);

describe('InterruptedTasks', () => {
  it('lists the tasks the office stopped by shutting down, the longest stopped first, by who works on each', () => {
    // Act
    renderWithOffice(<InterruptedTasks />, { snapshot: SNAPSHOT });

    // Assert
    expect({
      title:
        screen.getByRole('dialog', { name: 'Pick up where they stopped' }) instanceof HTMLElement,
      focused: document.activeElement?.getAttribute('role'),
      said:
        screen.getByText(/The office stopped while these 3 tasks were running/) instanceof
        HTMLElement,
      rows: rows(),
    }).toEqual({
      title: true,
      focused: 'dialog',
      said: true,
      rows: ['GraceTest the cart', 'AdaFix the VAT rounding', 'Software EngineerWrite the notes'],
    });
  });

  it('restarts one task, or all of them', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<InterruptedTasks />, { snapshot: SNAPSHOT });

    // Act
    await user.click(screen.getByRole('button', { name: 'Restart “Test the cart” (Grace)' }));
    await user.click(screen.getByRole('button', { name: 'Restart all' }));

    // Assert
    expect(client.commands.map((command) => command.input)).toEqual([
      { taskId: 'task-2' },
      { taskId: 'task-2' },
      { taskId: 'task-1' },
      { taskId: 'task-4' },
    ]);
  });

  it('goes away when put off, and asks again only for a task stopped later', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<InterruptedTasks />, { snapshot: SNAPSHOT });

    // Act
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    const putOff = screen.queryByRole('dialog');
    const next: OfficeSnapshot = {
      ...SNAPSHOT,
      tasks: [
        ...SNAPSHOT.tasks,
        aTask({ id: 'task-5', title: 'Tidy up', status: 'stopped', interruptedAt: LATER }),
      ],
    };
    act(() => client.emit({ type: 'snapshot', snapshot: next }));

    // Assert
    expect({ putOff, again: (await screen.findAllByRole('listitem')).length }).toEqual({
      putOff: null,
      again: 4,
    });
  });

  it('names a task nobody works on by its agent type’s id when the type is gone', () => {
    // Act
    renderWithOffice(<InterruptedTasks />, {
      snapshot: aSnapshot({
        tasks: [
          aTask({ staffId: undefined, agentTypeId: 'gone', status: 'stopped', interruptedAt: NOW }),
        ],
      }),
    });

    // Assert
    expect(rows()).toEqual(['goneFix the VAT rounding']);
  });

  it('asks nothing when the office stopped no task', () => {
    // Act
    renderWithOffice(<InterruptedTasks />, {
      snapshot: aSnapshot({ tasks: [aTask({ status: 'stopped' })] }),
    });

    // Assert
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes with Escape as when put off', async () => {
    // Arrange
    const { user } = renderWithOffice(<InterruptedTasks />, { snapshot: SNAPSHOT });

    // Act
    await user.keyboard('{Escape}');

    // Assert
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps only stopped tasks the office interrupted', () => {
    // Act
    const kept = interruptedTasks([
      aTask({ status: 'idle', interruptedAt: NOW }),
      aTask({ id: 'b', status: 'stopped' }),
    ]);

    // Assert
    expect(kept).toEqual([]);
  });
});
