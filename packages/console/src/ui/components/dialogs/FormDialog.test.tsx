import { Fail } from '@jsfsi-core/ts-crossplatform';
import { renderHook, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { type DialogRequest, useDialogs } from './DialogsContext';

function Open({ request }: { request: DialogRequest }) {
  const { openDialog } = useDialogs();
  useEffect(() => openDialog(request), [openDialog, request]);
  return null;
}

describe('Dialogs', () => {
  it.each<[DialogRequest, string]>([
    [{ kind: 'addFloor' }, 'Add a floor'],
    [{ kind: 'renameFloor', floorId: 'floor-1' }, 'Rename floor'],
    [{ kind: 'closeFloor', floorId: 'floor-1' }, 'Close orders-api?'],
    [{ kind: 'department', floorId: 'floor-1' }, 'Add a department'],
    [
      { kind: 'removeDepartment', floorId: 'floor-1', departmentId: 'dep-1' },
      'Remove Engineering?',
    ],
    [{ kind: 'hire', floorId: 'floor-1', departmentId: 'dep-1' }, 'Hire into Engineering'],
    [{ kind: 'person', staffId: 'staff-1' }, 'Edit Ada'],
    [{ kind: 'fire', staffId: 'staff-1' }, 'Fire Ada?'],
    [{ kind: 'newTask', floorId: 'floor-1' }, 'New task'],
    [{ kind: 'settings' }, 'Office settings'],
    [{ kind: 'agentType' }, 'New agent type'],
    [{ kind: 'harness' }, 'New harness'],
  ])('opens the dialog asked for by %o', async (request, title) => {
    // Act
    renderWithOffice(<Open request={request} />);

    // Assert
    expect(await screen.findByRole('dialog', { name: title })).toBeInTheDocument();
  });

  it('shows no dialog until one is asked for', () => {
    // Act
    renderWithOffice(null);

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('needs a provider above it', () => {
    // Arrange
    const silence = vi.spyOn(console, 'error').mockImplementation(() => {});

    // Act
    const render = () => renderHook(() => useDialogs());

    // Assert
    expect(render).toThrow('useDialogs needs a DialogsProvider above it.');
    silence.mockRestore();
  });
});

describe('FormDialog', () => {
  const request: DialogRequest = { kind: 'renameFloor', floorId: 'floor-1' };

  it('closes without doing anything when cancelled', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={request} />);
    await screen.findByRole('dialog', { name: 'Rename floor' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Assert
    expect({ dialog: screen.queryByRole('dialog'), commands: client.commands }).toEqual({
      dialog: null,
      commands: [],
    });
  });

  it('closes when the reader presses Escape', async () => {
    // Arrange
    const { user } = renderWithOffice(<Open request={request} />);
    await screen.findByRole('dialog', { name: 'Rename floor' });

    // Act
    await user.keyboard('{Escape}');

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes once the work succeeds', async () => {
    // Arrange
    const { user } = renderWithOffice(<Open request={request} />);
    await screen.findByRole('dialog', { name: 'Rename floor' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('stays open, ready to try again, when the work fails', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={request} />);
    client.commandResults['floors.rename'] = Fail(
      new OfficeFailure({ name: 'FloorNotFoundFailure' }),
    );
    await screen.findByRole('dialog', { name: 'Rename floor' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});
