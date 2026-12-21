import { Fail } from '@jsfsi-core/ts-crossplatform';
import { screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { aFloor, anAgentType, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { FLOOR_LOOK_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { type DialogRequest, useDialogs } from './DialogsContext';

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

function Open({ request }: { request: DialogRequest }) {
  const { openDialog } = useDialogs();
  useEffect(() => openDialog(request), [openDialog, request]);
  return null;
}

describe('RenameFloorDialog', () => {
  it('renames the floor', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'renameFloor', floorId: 'floor-1' }} />,
    );
    const name = await screen.findByLabelText('Floor name');

    // Act
    await user.clear(name);
    await user.type(name, 'billing');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'floors.rename', input: { floorId: 'floor-1', name: 'billing' } },
    ]);
  });

  it('cannot save an empty name', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <Open request={{ kind: 'renameFloor', floorId: 'floor-1' }} />,
    );
    const name = await screen.findByLabelText('Floor name');

    // Act
    await user.clear(name);

    // Assert
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('shows nothing for a floor that is gone', () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'renameFloor', floorId: 'gone' }} />);

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('FloorSettingsDialog', () => {
  it('starts off and asks the office to write the library into the project', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'floorSettings', floorId: 'floor-1' }} />,
    );
    const library = await screen.findByRole('switch', {
      name: 'Also write the library into the project for agents run outside Cubo',
    });
    const before = library.getAttribute('aria-checked');

    // Act
    await user.click(library);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ before, commands: client.commands }).toEqual({
      before: 'false',
      commands: [{ name: 'floors.setLibraryInProject', input: { floorId: 'floor-1', on: true } }],
    });
  });

  it('switches it back off on a floor that had it on', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'floorSettings', floorId: 'floor-1' }} />,
      { snapshot: aSnapshot({ floors: [aFloor({ libraryInProject: true })] }) },
    );
    const library = await screen.findByRole('switch', {
      name: 'Also write the library into the project for agents run outside Cubo',
    });

    // Act
    await user.click(library);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'floors.setLibraryInProject', input: { floorId: 'floor-1', on: false } },
    ]);
  });

  it('shows nothing for a floor that is gone', () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'floorSettings', floorId: 'gone' }} />);

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('CloseFloorDialog', () => {
  it('closes the floor and goes home', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'closeFloor', floorId: 'floor-1' }} />,
      {
        route: '/floors/floor-1',
      },
    );
    await screen.findByRole('dialog', { name: 'Close orders-api?' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Close floor' }));
    await waitFor(() => expect(locationSpy.current).toBe('/'));

    // Assert
    expect({ commands: client.commands, location: locationSpy.current }).toEqual({
      commands: [{ name: 'floors.close', input: { floorId: 'floor-1' } }],
      location: '/',
    });
  });

  it('says what leaves with the floor, and deletes its folder and worktrees from disk when asked', async () => {
    // Arrange
    const snapshot = aSnapshot({
      floors: [aFloor({ git: { baseBranch: 'main' } })],
      staff: [aPerson(), aPerson({ id: 'staff-2' })],
      tasks: [
        aTask({ status: 'working' }),
        aTask({ id: 'task-2', status: 'closed' }),
        aTask({ id: 'task-3', floorId: 'x' }),
      ],
    });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'closeFloor', floorId: 'floor-1' }} />,
      {
        route: '/floors/floor-1',
        snapshot,
      },
    );
    const dialog = await screen.findByRole('dialog', { name: 'Close orders-api?' });
    const facts = dialog.querySelector('dl')?.textContent;
    const working = screen.getByText(/will be stopped/).textContent;

    // Act
    await user.click(screen.getByRole('switch', { name: 'Also delete this folder from disk' }));
    const warning = screen.getByText(/This cannot be undone/).textContent;
    await user.click(screen.getByRole('button', { name: 'Close and delete' }));

    // Assert
    expect({ facts, working, warning, sent: client.commands }).toEqual({
      facts: 'Folder/work/orders-apiPeople2Open tasks1',
      working: '1 person is working now and will be stopped.',
      warning:
        'Deletes /work/orders-api and the worktrees beside it with everything in them. This cannot be undone.',
      sent: [{ name: 'floors.close', input: { floorId: 'floor-1', deleteFolder: true } }],
    });
  });

  it('warns about deleting a plain folder without worktrees', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <Open request={{ kind: 'closeFloor', floorId: 'floor-1' }} />,
    );
    await screen.findByRole('dialog', { name: 'Close orders-api?' });

    // Act
    await user.click(screen.getByRole('switch', { name: 'Also delete this folder from disk' }));

    // Assert
    expect(screen.getByText(/This cannot be undone/).textContent).toBe(
      'Deletes /work/orders-api with everything in them. This cannot be undone.',
    );
  });

  it('stays on the floor when it cannot be closed', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'closeFloor', floorId: 'floor-1' }} />,
      {
        route: '/floors/floor-1',
      },
    );
    client.commandResults['floors.close'] = Fail(
      new OfficeFailure({ name: 'FloorNotFoundFailure' }),
    );
    await screen.findByRole('dialog', { name: 'Close orders-api?' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Close floor' }));

    // Assert
    expect({
      dialog: screen.getByRole('dialog').getAttribute('role'),
      location: locationSpy.current,
    }).toEqual({
      dialog: 'dialog',
      location: '/floors/floor-1',
    });
  });

  it('shows nothing for a floor that is gone', () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'closeFloor', floorId: 'gone' }} />);

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('DepartmentDialog', () => {
  const snapshot = aSnapshot({
    agentTypes: [anAgentType(), anAgentType({ id: 'reviewer', title: 'Reviewer' })],
  });

  it('adds a department with a colour and a default agent type', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'department', floorId: 'floor-1' }} />,
      {
        snapshot,
      },
    );
    await screen.findByRole('dialog', { name: 'Add a department' });

    // Act
    await user.type(screen.getByLabelText('Name'), 'Design');
    await user.click(screen.getByRole('button', { name: 'rose' }));
    await user.selectOptions(screen.getByLabelText('Hires by default'), 'Reviewer');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'departments.add',
        input: {
          floorId: 'floor-1',
          name: 'Design',
          color: 'rose',
          defaultAgentTypeId: 'reviewer',
        },
      },
    ]);
  });

  it('adds a department with only a name', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'department', floorId: 'floor-1' }} />,
      {
        snapshot,
      },
    );
    await screen.findByRole('dialog', { name: 'Add a department' });

    // Act
    await user.type(screen.getByLabelText('Name'), 'Design');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'departments.add', input: { floorId: 'floor-1', name: 'Design' } },
    ]);
  });

  it.each([
    ['the office view', 'office', ['Added · see it on Board']],
    ['the board', 'board', []],
  ])('says where to see a department added from %s', async (_, look, said) => {
    // Arrange
    vi.mocked(toast.success).mockClear();
    localStorage.setItem(FLOOR_LOOK_KEY, look);
    const { user } = renderWithOffice(
      <Open request={{ kind: 'department', floorId: 'floor-1' }} />,
      { snapshot },
    );
    await screen.findByRole('dialog', { name: 'Add a department' });

    // Act
    await user.type(screen.getByLabelText('Name'), 'Design');
    await user.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Assert
    expect(vi.mocked(toast.success).mock.calls.map(([message]) => message)).toEqual(said);
  });

  it('marks the colour picked', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <Open request={{ kind: 'department', floorId: 'floor-1' }} />,
      { snapshot },
    );
    await screen.findByRole('dialog', { name: 'Add a department' });

    // Act
    await user.click(screen.getByRole('button', { name: 'sky' }));

    // Assert
    expect(
      screen
        .getAllByRole('button', { pressed: true })
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['sky']);
  });

  it('edits a department, keeping its colour', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'department', floorId: 'floor-1', departmentId: 'dep-1' }} />,
      { snapshot },
    );
    await screen.findByRole('dialog', { name: 'Edit department' });

    // Act
    await user.type(screen.getByLabelText('Name'), ' team');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'departments.update',
        input: {
          floorId: 'floor-1',
          departmentId: 'dep-1',
          name: 'Engineering team',
          color: 'violet',
          defaultAgentTypeId: 'software-engineer',
        },
      },
    ]);
  });

  it('clears the default agent type of a department', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'department', floorId: 'floor-1', departmentId: 'dep-1' }} />,
      { snapshot },
    );
    await screen.findByRole('dialog', { name: 'Edit department' });

    // Act
    await user.selectOptions(screen.getByLabelText('Hires by default'), 'No default');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'departments.update',
        input: {
          floorId: 'floor-1',
          departmentId: 'dep-1',
          name: 'Engineering',
          color: 'violet',
          defaultAgentTypeId: null,
        },
      },
    ]);
  });

  it('stays open when the department cannot be saved', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'department', floorId: 'floor-1' }} />,
      {
        snapshot,
      },
    );
    client.commandResults['departments.add'] = Fail(
      new OfficeFailure({ name: 'DepartmentNameTakenFailure' }),
    );
    await screen.findByRole('dialog', { name: 'Add a department' });

    // Act
    await user.type(screen.getByLabelText('Name'), 'Engineering');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect(screen.getByRole('dialog', { name: 'Add a department' })).toBeInTheDocument();
  });
});

describe('RemoveDepartmentDialog', () => {
  it('removes an empty department', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'removeDepartment', floorId: 'floor-1', departmentId: 'dep-1' }} />,
      { snapshot: aSnapshot({ staff: [] }) },
    );
    await screen.findByRole('dialog', { name: 'Remove Engineering?' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Remove' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'departments.remove', input: { floorId: 'floor-1', departmentId: 'dep-1' } },
    ]);
  });

  it("moves a department's people to the department chosen before removing it", async () => {
    // Arrange
    const floor = aFloor({
      departments: [
        { id: 'dep-1', name: 'Engineering', color: 'violet' },
        { id: 'dep-2', name: 'Quality', color: 'teal' },
        { id: 'dep-3', name: 'Docs', color: 'amber' },
      ],
    });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'removeDepartment', floorId: 'floor-1', departmentId: 'dep-1' }} />,
      { snapshot: aSnapshot({ floors: [floor] }) },
    );
    await screen.findByRole('dialog', { name: 'Remove Engineering?' });

    // Act
    await user.selectOptions(screen.getByLabelText('Move its person to'), 'Docs');
    await user.click(screen.getByRole('button', { name: 'Remove' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'departments.remove',
        input: { floorId: 'floor-1', departmentId: 'dep-1', moveTo: 'dep-3' },
      },
    ]);
  });

  it('says where people would go is missing when the department is the only one', async () => {
    // Act
    renderWithOffice(
      <Open request={{ kind: 'removeDepartment', floorId: 'floor-1', departmentId: 'dep-1' }} />,
    );
    await screen.findByRole('dialog', { name: 'Remove Engineering?' });

    // Assert
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Its people need another department to move to.',
    );
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled();
  });

  it('shows nothing for a department that is gone', () => {
    // Act
    renderWithOffice(
      <Open request={{ kind: 'removeDepartment', floorId: 'gone', departmentId: 'dep-1' }} />,
    );

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
