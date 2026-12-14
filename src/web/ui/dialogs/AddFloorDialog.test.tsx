import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';

import { OfficeFailure } from '../../domain/models/OfficeFailure';
import { FakeOfficeClient } from '../../test/FakeOfficeClient';
import { locationSpy, renderWithOffice } from '../../test/renderWithOffice';
import { useDialogs } from './DialogsContext';

function OpenAddFloor() {
  const { openDialog } = useDialogs();
  useEffect(() => openDialog({ kind: 'addFloor' }), [openDialog]);
  return null;
}

async function openDialog(client = new FakeOfficeClient()) {
  const rendered = renderWithOffice(<OpenAddFloor />, { client });
  const dialog = await screen.findByRole('dialog', { name: 'Add a floor' });
  await within(dialog).findByRole('button', { name: 'work' });
  return { ...rendered, dialog };
}

describe('AddFloorDialog', () => {
  it('starts in the folder the office suggests', async () => {
    // Act
    const { client } = await openDialog();

    // Assert
    expect(screen.getByLabelText('Folder')).toHaveValue('/home/ada');
    expect(client.folderRequests).toEqual([undefined]);
  });

  it('goes into a sub-folder', async () => {
    // Arrange
    const { user, client } = await openDialog();
    client.listing = { path: '/home/ada/work', parent: '/home/ada', roots: ['/'], folders: [] };

    // Act
    await user.click(screen.getByRole('button', { name: 'work' }));

    // Assert
    expect(await screen.findByText('No sub-folders here.')).toBeInTheDocument();
    expect(screen.getByLabelText('Folder')).toHaveValue('/home/ada/work');
    expect(client.folderRequests).toEqual([undefined, '/home/ada/work']);
  });

  it('goes up to the parent folder', async () => {
    // Arrange
    const { user, client } = await openDialog();

    // Act
    await user.click(screen.getByRole('button', { name: 'Parent folder' }));

    // Assert
    expect(client.folderRequests).toEqual([undefined, '/home']);
  });

  it('cannot go up from the top of the disk', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.listing = { path: '/', roots: ['/'], folders: [{ name: 'home', path: '/home' }] };

    // Act
    renderWithOffice(<OpenAddFloor />, { client });

    // Assert
    expect(await screen.findByRole('button', { name: 'home' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Parent folder' })).toBeDisabled();
  });

  it('offers every disk when there are several', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.listing = { path: 'C:\\', roots: ['C:\\', 'D:\\'], folders: [{ name: 'Users', path: 'C:\\Users' }] };
    const { user } = renderWithOffice(<OpenAddFloor />, { client });

    // Act
    await user.click(await screen.findByRole('button', { name: 'D:\\' }));

    // Assert
    expect(client.folderRequests).toEqual([undefined, 'D:\\']);
  });

  it('browses to a folder typed in when Enter is pressed', async () => {
    // Arrange
    const { user, client } = await openDialog();
    const path = screen.getByLabelText('Folder');

    // Act
    await user.clear(path);
    await user.type(path, '/srv{Enter}');

    // Assert
    expect({ requests: client.folderRequests, dialog: screen.getByRole('dialog').getAttribute('role') }).toEqual({
      requests: [undefined, '/srv'],
      dialog: 'dialog',
    });
  });

  it('says when a folder cannot be found, until a good one is picked', async () => {
    // Arrange
    const { user, client } = await openDialog();
    client.folderFailure = new OfficeFailure({ name: 'FolderNotFoundFailure', path: '/nope' });
    const path = screen.getByLabelText('Folder');
    await user.clear(path);
    await user.type(path, '/nope{Enter}');
    const shown = (await screen.findByRole('alert')).textContent;
    client.folderFailure = undefined;

    // Act
    await user.click(screen.getByRole('button', { name: 'work' }));

    // Assert
    expect({ shown, alert: screen.queryByRole('alert') }).toEqual({
      shown: 'There is no folder at /nope.',
      alert: null,
    });
  });

  it('opens the folder as a floor, with the name given, and goes to it', async () => {
    // Arrange
    const { user, client } = await openDialog();
    client.commandResults['floors.open'] = Ok({ id: 'floor-9' });

    // Act
    await user.type(screen.getByLabelText('Floor name'), '  billing  ');
    await user.click(screen.getByRole('button', { name: 'Open this folder' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Assert
    expect({ commands: client.commands, location: locationSpy.current, dialog: screen.queryByRole('dialog') }).toEqual({
      commands: [{ name: 'floors.open', input: { path: '/home/ada', name: 'billing' } }],
      location: '/floors/floor-9',
      dialog: null,
    });
  });

  it('lets the floor be named after its folder', async () => {
    // Arrange
    const { user, client } = await openDialog();

    // Act
    await user.click(screen.getByRole('button', { name: 'Open this folder' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Assert
    expect({ commands: client.commands, location: locationSpy.current, dialog: screen.queryByRole('dialog') }).toEqual({
      commands: [{ name: 'floors.open', input: { path: '/home/ada' } }],
      location: '/',
      dialog: null,
    });
  });

  it('stays open when the folder cannot be opened', async () => {
    // Arrange
    const { user, client } = await openDialog();
    client.commandResults['floors.open'] = Fail(new OfficeFailure({ name: 'FloorAlreadyOpenFailure' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Open this folder' }));

    // Assert
    expect({ location: locationSpy.current, dialog: screen.getByRole('dialog').getAttribute('role') }).toEqual({
      location: '/',
      dialog: 'dialog',
    });
  });

  it('offers to make a new folder in the folder being browsed', async () => {
    // Arrange
    const { dialog } = await openDialog();

    // Act
    const newFolder = within(dialog).queryByRole('button', { name: 'New folder' });

    // Assert
    expect(newFolder).toBeInTheDocument();
  });

  it('cannot open without a folder', async () => {
    // Arrange
    const { user } = await openDialog();

    // Act
    await user.clear(screen.getByLabelText('Folder'));

    // Assert
    expect(screen.getByRole('button', { name: 'Open this folder' })).toBeDisabled();
  });
});
