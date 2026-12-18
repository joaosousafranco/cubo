import { screen } from '@testing-library/react';

import { locationSpy, renderWithOffice } from '../../../test/renderWithOffice';
import { useDrawer } from './useDrawer';

function DrawerProbe() {
  const drawer = useDrawer();
  return (
    <>
      <output>{`${drawer.staffId ?? '-'}/${drawer.taskId ?? '-'}`}</output>
      <button type="button" onClick={() => drawer.open({ staffId: 'staff-2' })}>
        Person
      </button>
      <button type="button" onClick={() => drawer.open({ staffId: 'staff-2', taskId: 'task-2' })}>
        Task
      </button>
      <button type="button" onClick={() => drawer.open({ taskId: 'task-3' })}>
        Queued
      </button>
      <button type="button" onClick={drawer.close}>
        Close
      </button>
    </>
  );
}

describe('useDrawer', () => {
  it('reads the person and the task from the address', () => {
    // Act
    renderWithOffice(<DrawerProbe />, { route: '/?person=staff-1&task=task-1' });

    // Assert
    expect(screen.getByRole('status')).toHaveTextContent('staff-1/task-1');
  });

  it('opens a task of a person, keeping the rest of the address', async () => {
    // Arrange
    const { user } = renderWithOffice(<DrawerProbe />, { route: '/inbox?view=all' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Task' }));

    // Assert
    expect(locationSpy.current).toBe('/inbox?view=all&person=staff-2&task=task-2');
  });

  it('opens a person without a task, forgetting the task shown before', async () => {
    // Arrange
    const { user } = renderWithOffice(<DrawerProbe />, { route: '/?person=staff-1&task=task-1' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Person' }));

    // Assert
    expect(locationSpy.current).toBe('/?person=staff-2');
  });

  it('closes, keeping the rest of the address', async () => {
    // Arrange
    const { user } = renderWithOffice(<DrawerProbe />, {
      route: '/inbox?person=staff-1&task=task-1&view=all',
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Close' }));

    // Assert
    expect([locationSpy.current, screen.getByRole('status').textContent]).toEqual([
      '/inbox?view=all',
      '-/-',
    ]);
  });

  it('opens a task that waits for its person, without one', async () => {
    // Arrange
    const { user } = renderWithOffice(<DrawerProbe />, { route: '/?person=staff-1&task=task-1' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Queued' }));

    // Assert
    expect(locationSpy.current).toBe('/?task=task-3');
  });
});
