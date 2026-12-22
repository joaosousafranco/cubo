import { screen, waitFor } from '@testing-library/react';

import { aSnapshot } from '../../../../test/fixtures';
import { eventually } from '../../../../test/flush';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { FloorPage } from './FloorPage';

const route = { route: '/floors/floor-1', path: '/floors/:floorId' };

describe('focus when a dialog opened from the floor closes', () => {
  afterEach(() => localStorage.clear());

  it('goes back to the Hire spot drawn in the floor after Escape', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, {
      ...route,
      snapshot: aSnapshot(),
    });
    const [hire = document.body] = screen.getAllByRole('button', { name: 'Hire' });
    await user.click(hire);
    await screen.findByRole('dialog', { name: 'Hire into Engineering' });

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await eventually(() => expect(document.activeElement).toBe(hire));
  });

  it('goes back to the floor menu’s button after Add department closes, as the menu item is gone', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: aSnapshot() });
    const trigger = screen.getByRole('button', { name: 'orders-api' });
    await user.click(trigger);
    await user.click(await screen.findByRole('menuitem', { name: 'Add department' }));
    await screen.findByRole('dialog');

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await eventually(() => expect(document.activeElement).toBe(trigger));
  });
});
