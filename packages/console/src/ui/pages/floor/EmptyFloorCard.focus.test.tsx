import { screen, waitFor } from '@testing-library/react';

import { aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { AppBar } from '../../app/shell/AppBar';
import { Dock } from '../../components/dock/Dock';
import { FloorPage } from './FloorPage';

describe('EmptyFloorCard and the Give a task dialog', () => {
  afterEach(() => localStorage.clear());

  it('gives the focus back to its Give a task button when the dialog closes with Escape', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <>
        <AppBar />
        <FloorPage />
        <Dock />
      </>,
      { snapshot: aSnapshot({ staff: [] }), route: '/floors/floor-1', path: '/floors/:floorId' },
    );
    const giveTask = screen.getByRole('button', { name: 'Give a task' });
    await user.click(giveTask);
    await screen.findByRole('dialog', { name: 'New task' });

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() =>
      expect({ dialog: screen.queryByRole('dialog'), focused: document.activeElement }).toEqual({
        dialog: null,
        focused: giveTask,
      }),
    );
  });
});
