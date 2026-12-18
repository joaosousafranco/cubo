import { Looks } from '@cubo/contract/kernel/Looks';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { toast } from 'sonner';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import {
  aFloor,
  aHarness,
  anAgentType,
  aPerson,
  aSnapshot,
  aTask,
  NOW,
} from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { type DialogRequest, useDialogs } from './DialogsContext';

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

function Open({ request }: { request: DialogRequest }) {
  const { openDialog } = useDialogs();
  useEffect(() => openDialog(request), [openDialog, request]);
  return null;
}

const twoTypes = aSnapshot({
  agentTypes: [anAgentType(), anAgentType({ id: 'reviewer', title: 'Reviewer' })],
});

describe('HireDialog', () => {
  const hire: DialogRequest = { kind: 'hire', floorId: 'floor-1', departmentId: 'dep-1' };

  it('hires the department default, named, and opens the new person', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={hire} />, { snapshot: twoTypes });
    client.commandResults['staff.hire'] = Ok({ id: 'staff-9' });
    await screen.findByRole('dialog', { name: 'Hire into Engineering' });

    // Act
    await user.type(screen.getByLabelText('Name'), ' Grace ');
    await user.click(screen.getByRole('button', { name: 'Hire' }));
    // The new person opens once the hire comes back, which a busy machine may take a moment for.
    await waitFor(() => expect(locationSpy.current).toBe('/?person=staff-9'));

    // Assert
    expect({ commands: client.commands, location: locationSpy.current }).toEqual({
      commands: [
        {
          name: 'staff.hire',
          input: {
            floorId: 'floor-1',
            departmentId: 'dep-1',
            agentTypeId: 'software-engineer',
            name: 'Grace',
          },
        },
      ],
      location: '/?person=staff-9',
    });
  });

  it('shows what the chosen agent type is for and the library skills its new hire will use', async () => {
    // Arrange
    const skill = {
      id: 'quality-gate',
      description: 'Runs the checks.',
      userInvocable: false,
      text: '',
      builtIn: true,
    };
    const snapshot = aSnapshot({
      agentTypes: [
        anAgentType({ skills: ['quality-gate', 'gone'] }),
        anAgentType({ id: 'reviewer', title: 'Reviewer', description: '' }),
      ],
      skills: [skill],
    });
    const { user } = renderWithOffice(<Open request={hire} />, { snapshot });
    await screen.findByRole('dialog', { name: 'Hire into Engineering' });
    const skills = screen.getByRole('list', { name: 'Skills' });

    // Act
    const developer = {
      about: screen.getByText('Builds things.').textContent,
      skills: skills.textContent,
      tip: screen.getByText('quality-gate').getAttribute('title'),
    };
    await user.selectOptions(screen.getByLabelText('Agent type'), 'Reviewer');

    // Assert
    expect({
      developer,
      reviewer: [
        screen.queryByText('Builds things.'),
        screen.getByText('This agent type uses no skills from the library.').textContent,
      ],
    }).toEqual({
      developer: { about: 'Builds things.', skills: 'Skillsquality-gate', tip: 'Runs the checks.' },
      reviewer: [null, 'This agent type uses no skills from the library.'],
    });
  });

  it('hires another agent type with a random name', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={hire} />, { snapshot: twoTypes });
    await screen.findByRole('dialog', { name: 'Hire into Engineering' });

    // Act
    await user.selectOptions(screen.getByLabelText('Agent type'), 'Reviewer');
    await user.click(screen.getByRole('button', { name: 'Hire' }));

    // Assert
    expect({ commands: client.commands, location: locationSpy.current }).toEqual({
      commands: [
        {
          name: 'staff.hire',
          input: { floorId: 'floor-1', departmentId: 'dep-1', agentTypeId: 'reviewer' },
        },
      ],
      location: '/',
    });
  });

  it('picks the first agent type when the department has no default', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={hire} />, {
      snapshot: aSnapshot({
        floors: [aFloor({ departments: [{ id: 'dep-1', name: 'Engineering', color: 'violet' }] })],
        agentTypes: [anAgentType({ id: 'reviewer', title: 'Reviewer' })],
      }),
    });
    await screen.findByRole('dialog', { name: 'Hire into Engineering' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Hire' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'staff.hire',
        input: { floorId: 'floor-1', departmentId: 'dep-1', agentTypeId: 'reviewer' },
      },
    ]);
  });

  it('cannot hire when there is no agent type', async () => {
    // Act
    renderWithOffice(<Open request={hire} />, {
      snapshot: aSnapshot({
        floors: [aFloor({ departments: [{ id: 'dep-1', name: 'Engineering', color: 'violet' }] })],
        agentTypes: [],
      }),
    });

    // Assert
    expect(await screen.findByRole('button', { name: 'Hire' })).toBeDisabled();
  });

  it('stays open when the hire fails', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={hire} />);
    client.commandResults['staff.hire'] = Fail(
      new OfficeFailure({ name: 'DepartmentNotFoundFailure' }),
    );
    await screen.findByRole('dialog', { name: 'Hire into Engineering' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Hire' }));

    // Assert
    expect({
      dialog: screen.getByRole('dialog').getAttribute('role'),
      location: locationSpy.current,
    }).toEqual({
      dialog: 'dialog',
      location: '/',
    });
  });

  it('shows nothing for a department that is gone', () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'hire', floorId: 'floor-1', departmentId: 'gone' }} />);

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('HireDirectorDialog', () => {
  const hireDirector: DialogRequest = { kind: 'hireDirector', floorId: 'floor-1' };
  const withDirectorType = aSnapshot({
    agentTypes: [anAgentType(), anAgentType({ id: 'unit-director', title: 'Unit Director' })],
  });

  it('hires a Unit Director by default and opens the new director', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={hireDirector} />, {
      snapshot: withDirectorType,
    });
    client.commandResults['floors.hireLead'] = Ok({ id: 'staff-9' });
    await screen.findByRole('dialog', { name: 'Hire a director for orders-api' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Hire director' }));
    await waitFor(() => expect(locationSpy.current).toBe('/?person=staff-9'));

    // Assert
    expect({ commands: client.commands, location: locationSpy.current }).toEqual({
      commands: [
        { name: 'floors.hireLead', input: { floorId: 'floor-1', agentTypeId: 'unit-director' } },
      ],
      location: '/?person=staff-9',
    });
  });

  it('hires another type, the first one when the floor has no Unit Director, in Portuguese too', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={hireDirector} />, {
      snapshot: twoTypes,
    });
    act(() => {
      void i18n.changeLanguage('pt-PT');
    });
    await screen.findByRole('dialog', { name: 'Contratar um diretor para orders-api' });
    const first = (screen.getByLabelText('Tipo de agente') as HTMLSelectElement).value;

    // Act
    await user.selectOptions(screen.getByLabelText('Tipo de agente'), 'Reviewer');
    await user.click(screen.getByRole('button', { name: 'Contratar diretor' }));

    // Assert
    expect({ first, commands: client.commands, location: locationSpy.current }).toEqual({
      first: 'software-engineer',
      commands: [
        { name: 'floors.hireLead', input: { floorId: 'floor-1', agentTypeId: 'reviewer' } },
      ],
      location: '/',
    });
  });

  it('stays open when the floor already has a director', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={hireDirector} />, {
      snapshot: withDirectorType,
    });
    client.commandResults['floors.hireLead'] = Fail(
      new OfficeFailure({ name: 'FloorHasLeadFailure' }),
    );
    await screen.findByRole('dialog');

    // Act
    await user.click(screen.getByRole('button', { name: 'Hire director' }));

    // Assert
    expect({ open: screen.queryByRole('dialog') !== null, location: locationSpy.current }).toEqual({
      open: true,
      location: '/',
    });
  });

  it('cannot hire without an agent type', async () => {
    // Act
    renderWithOffice(<Open request={hireDirector} />, { snapshot: aSnapshot({ agentTypes: [] }) });

    // Assert
    expect(await screen.findByRole('button', { name: 'Hire director' })).toBeDisabled();
  });

  it('shows nothing for a floor that is gone', () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'hireDirector', floorId: 'gone' }} />);

    // Assert
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('PersonDialog', () => {
  const edit: DialogRequest = { kind: 'person', staffId: 'staff-1' };
  const snapshot = aSnapshot({
    floors: [
      aFloor({
        departments: [
          { id: 'dep-1', name: 'Engineering', color: 'violet' },
          { id: 'dep-2', name: 'Quality', color: 'rose' },
        ],
      }),
    ],
    agentTypes: [anAgentType(), anAgentType({ id: 'reviewer', title: 'Reviewer' })],
  });

  afterEach(() => vi.restoreAllMocks());

  it('saves the person as edited', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={edit} />, { snapshot });
    await screen.findByRole('dialog', { name: 'Edit Ada' });

    // Act
    await user.clear(screen.getByLabelText('Name'));
    await user.type(screen.getByLabelText('Name'), 'Grace');
    await user.selectOptions(screen.getByLabelText('Department'), 'Quality');
    await user.selectOptions(screen.getByLabelText('Agent type'), 'Reviewer');
    await user.type(screen.getByLabelText('Notes'), 'Careful.');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'staff.update',
        input: {
          staffId: 'staff-1',
          name: 'Grace',
          departmentId: 'dep-2',
          agentTypeId: 'reviewer',
          notes: 'Careful.',
          look: aPerson().look,
        },
      },
    ]);
  });

  it('gives the person a new look', async () => {
    // Arrange
    vi.spyOn(Date, 'now').mockReturnValue(42);
    const { user, client } = renderWithOffice(<Open request={edit} />, { snapshot });
    await screen.findByRole('dialog', { name: 'Edit Ada' });

    // Act
    await user.click(screen.getByRole('button', { name: 'New look' }));
    await user.click(screen.getByRole('button', { name: 'New look' }));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'staff.update',
        input: {
          staffId: 'staff-1',
          name: 'Ada',
          departmentId: 'dep-1',
          agentTypeId: 'software-engineer',
          notes: '',
          look: new Looks().lookFromSeed('staff-1:2:42'),
        },
      },
    ]);
  });

  it('changes one part of the look at a time, going round at either end', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={edit} />, { snapshot });
    await screen.findByRole('dialog', { name: 'Edit Ada' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Previous Skin' }));
    await user.click(screen.getByRole('button', { name: 'Previous Skin' }));
    await user.click(screen.getByRole('button', { name: 'Next Hair colour' }));
    await user.click(screen.getByRole('button', { name: 'Next Accessory' }));
    const shown = screen.getByRole('list', { name: 'Look' }).textContent;
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({ shown, look: client.commands[0]?.input }).toEqual({
      shown: 'Skin6 of 6Hair colour4 of 8Hairstyle4 of 6Clothes5 of 8Accessory3 of 4',
      look: expect.objectContaining({
        look: { skin: 5, hair: 3, hairStyle: 3, shirt: 4, accessory: 2 },
      }),
    });
  });

  it('keeps showing the person while the name is cleared, but cannot save it', async () => {
    // Arrange
    const { user } = renderWithOffice(<Open request={edit} />, { snapshot });
    await screen.findByRole('dialog', { name: 'Edit Ada' });

    // Act
    await user.clear(screen.getByLabelText('Name'));

    // Assert
    expect(screen.getByRole('img', { name: 'Ada' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('offers no departments when the floor is gone', async () => {
    // Act
    renderWithOffice(<Open request={edit} />, { snapshot: aSnapshot({ floors: [] }) });

    // Assert
    expect(await screen.findByLabelText('Department')).toBeEmptyDOMElement();
  });

  it('shows nothing for a person who is gone', () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'person', staffId: 'gone' }} />);

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('models', () => {
  const withCatalog = aSnapshot({
    harnesses: [
      aHarness({
        probe: {
          agentName: 'claude',
          models: [{ id: 'opus', name: 'Opus' }],
          efforts: [
            { id: 'low', name: 'Low' },
            { id: 'high', name: 'High' },
          ],
          modes: [],
          authMethods: [],
          supportsResume: true,
          needsSignIn: false,
          probedAt: NOW,
        },
      }),
    ],
  });

  it('hires with a tier', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'hire', floorId: 'floor-1', departmentId: 'dep-1' }} />,
      { snapshot: withCatalog },
    );
    await screen.findByRole('dialog', { name: 'Hire into Engineering' });

    // Act
    await user.selectOptions(screen.getByLabelText('Model'), 'Pro');
    await user.click(screen.getByRole('button', { name: 'Hire' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'staff.hire',
        input: {
          floorId: 'floor-1',
          departmentId: 'dep-1',
          agentTypeId: 'software-engineer',
          modelId: 'tier:pro',
        },
      },
    ]);
  });

  it("pins a person's model on their profile, and clears it", async () => {
    // Arrange
    const pinned = aSnapshot({ ...withCatalog, staff: [aPerson({ modelId: 'opus' })] });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'person', staffId: 'staff-1' }} />,
      {
        snapshot: pinned,
      },
    );
    await screen.findByRole('dialog', { name: 'Edit Ada' });

    // Act
    await user.selectOptions(screen.getByLabelText('Model'), "The harness's default");
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'staff.update',
        input: expect.objectContaining({ staffId: 'staff-1', modelId: null }),
      },
    ]);
  });

  it('pins a model for someone who had none', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'person', staffId: 'staff-1' }} />,
      {
        snapshot: withCatalog,
      },
    );
    await screen.findByRole('dialog', { name: 'Edit Ada' });

    // Act
    await user.selectOptions(screen.getByLabelText('Model'), 'Opus');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'staff.update', input: expect.objectContaining({ modelId: 'opus' }) },
    ]);
  });

  it('hires with an effort', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'hire', floorId: 'floor-1', departmentId: 'dep-1' }} />,
      { snapshot: withCatalog },
    );
    await screen.findByRole('dialog', { name: 'Hire into Engineering' });

    // Act
    await user.selectOptions(screen.getByLabelText('Effort'), 'High');
    await user.click(screen.getByRole('button', { name: 'Hire' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'staff.hire',
        input: {
          floorId: 'floor-1',
          departmentId: 'dep-1',
          agentTypeId: 'software-engineer',
          effort: 'high',
        },
      },
    ]);
  });

  it("pins a person's effort on their profile, and clears it", async () => {
    // Arrange
    const pinned = aSnapshot({ ...withCatalog, staff: [aPerson({ effort: 'high' })] });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'person', staffId: 'staff-1' }} />,
      {
        snapshot: pinned,
      },
    );
    await screen.findByRole('dialog', { name: 'Edit Ada' });

    // Act
    await user.selectOptions(screen.getByLabelText('Effort'), "The harness's default");
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      {
        name: 'staff.update',
        input: expect.objectContaining({ staffId: 'staff-1', effort: null }),
      },
    ]);
  });

  it('pins an effort for someone who had none, and sends no effort when it is unchanged', async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'person', staffId: 'staff-1' }} />,
      {
        snapshot: withCatalog,
      },
    );
    await screen.findByRole('dialog', { name: 'Edit Ada' });

    // Act
    await user.selectOptions(screen.getByLabelText('Effort'), 'Low');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'staff.update', input: expect.objectContaining({ effort: 'low' }) },
    ]);
  });

  it('says when a profile model change takes effect', async () => {
    // Arrange
    renderWithOffice(<Open request={{ kind: 'person', staffId: 'staff-1' }} />, {
      snapshot: withCatalog,
    });

    // Act
    await screen.findByRole('dialog', { name: 'Edit Ada' });

    // Assert
    expect(screen.getByText(/Takes effect on their next task/)).toBeInTheDocument();
  });

  it("lists a never-probed harness's models from the profile and pins one of them", async () => {
    // Arrange
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'person', staffId: 'staff-1' }} />,
    );
    await screen.findByRole('dialog', { name: 'Edit Ada' });

    // Act
    await user.click(screen.getByRole('button', { name: 'List models' }));
    await act(async () => client.emit({ type: 'snapshot', snapshot: withCatalog }));
    await user.selectOptions(screen.getByLabelText('Model'), 'Opus');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Assert
    expect({
      commands: client.commands,
      listButton: screen.queryByRole('button', { name: 'List models' }),
    }).toEqual({
      commands: [
        { name: 'harnesses.probe', input: { harnessId: 'claude-code' } },
        {
          name: 'staff.update',
          input: expect.objectContaining({ staffId: 'staff-1', modelId: 'opus' }),
        },
      ],
      listButton: null,
    });
  });

  it('moves a pinned model from the text box to the list once a never-probed harness lists it', async () => {
    // Arrange
    const pinned = aSnapshot({ staff: [aPerson({ modelId: 'opus' })] });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'person', staffId: 'staff-1' }} />,
      {
        snapshot: pinned,
      },
    );
    await screen.findByRole('dialog', { name: 'Edit Ada' });

    // Act
    await user.click(screen.getByRole('button', { name: 'List models' }));
    await act(async () =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({ ...withCatalog, staff: pinned.staff }),
      }),
    );

    // Assert
    expect({
      select: screen.getByLabelText('Model'),
      typed: screen.queryByLabelText('Model id'),
    }).toEqual({
      select: expect.objectContaining({ value: 'opus' }),
      typed: null,
    });
  });

  it('hires with a typed model when the harness offers no models', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['harnesses.probe'] = Fail(
      new OfficeFailure({ name: 'HarnessUnavailableFailure', message: 'no npx' }),
    );
    const { user } = renderWithOffice(
      <Open request={{ kind: 'hire', floorId: 'floor-1', departmentId: 'dep-1' }} />,
      {
        client,
      },
    );
    await screen.findByRole('dialog', { name: 'Hire into Engineering' });

    // Act
    await user.click(screen.getByRole('button', { name: 'List models' }));
    await user.selectOptions(screen.getByLabelText('Model'), 'Another model…');
    await user.type(screen.getByLabelText('Model id'), 'my-model');
    await user.click(screen.getByRole('button', { name: 'Hire' }));

    // Assert
    expect(client.commands).toEqual([
      { name: 'harnesses.probe', input: { harnessId: 'claude-code' } },
      { name: 'staff.hire', input: expect.objectContaining({ modelId: 'my-model' }) },
    ]);
  });
});

describe('FireDialog', () => {
  const fire: DialogRequest = { kind: 'fire', staffId: 'staff-1' };

  it('fires the person and closes their drawer', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={fire} />, {
      route: '/?person=staff-1&task=task-1',
    });
    await screen.findByRole('dialog', { name: 'Fire Ada?' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Fire' }));
    await waitFor(() => expect(locationSpy.current).toBe('/'));

    // Assert
    expect({ commands: client.commands, location: locationSpy.current }).toEqual({
      commands: [{ name: 'staff.fire', input: { staffId: 'staff-1' } }],
      location: '/',
    });
  });

  it('keeps the drawer open when the person cannot be fired', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={fire} />, {
      route: '/?person=staff-1',
    });
    client.commandResults['staff.fire'] = Fail(new OfficeFailure({ name: 'StorageFailure' }));
    await screen.findByRole('dialog', { name: 'Fire Ada?' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Fire' }));

    // Assert
    expect(locationSpy.current).toBe('/?person=staff-1');
  });

  it('says their open tasks close', async () => {
    // Arrange
    const snapshot = aSnapshot({ tasks: [aTask(), aTask({ id: 'task-2', status: 'stopped' })] });

    // Act
    renderWithOffice(<Open request={fire} />, { snapshot });

    // Assert
    expect(await screen.findByRole('dialog', { name: 'Fire Ada?' })).toHaveTextContent(
      'Their 2 open tasks close, even in the middle of a turn.',
    );
  });

  it('shows nothing for a person who is gone', () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'fire', staffId: 'gone' }} />);

    // Assert
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('FireLoungeDialog', () => {
  const lounge: DialogRequest = { kind: 'fireLounge', floorId: 'floor-1' };
  const snapshot = aSnapshot({
    staff: [
      aPerson(),
      aPerson({ id: 'staff-2', name: 'Grace' }),
      aPerson({ id: 'staff-3', name: 'Linus' }),
    ],
    tasks: [
      aTask({ id: 'done', staffId: 'staff-3', status: 'closed' }),
      aTask({ staffId: 'staff-2', status: 'stopped', parentTaskId: 'done' }),
      aTask({ id: 'task-3', staffId: 'staff-3' }),
    ],
  });

  it('names who goes and that their stopped tasks close', async () => {
    // Act
    renderWithOffice(<Open request={lounge} />, { snapshot });

    // Assert
    const dialog = await screen.findByRole('dialog', { name: 'Fire the 2 people in the lounge?' });
    expect(dialog).toHaveTextContent('Who goes: Ada, Grace.');
    expect(dialog).toHaveTextContent('One of them has stopped tasks');
  });

  it('fires the lounge as shown and names who got work meanwhile', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={lounge} />, { snapshot });
    client.commandResults['staff.fireLounge'] = Ok({
      fired: ['staff-1'],
      kept: ['staff-2', 'ghost'],
    });
    await screen.findByRole('dialog', { name: 'Fire the 2 people in the lounge?' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Fire 2 people' }));

    // Assert
    expect({ commands: client.commands, dialog: screen.queryByRole('dialog') }).toEqual({
      commands: [
        {
          name: 'staff.fireLounge',
          input: { floorId: 'floor-1', staffIds: ['staff-1', 'staff-2'] },
        },
      ],
      dialog: null,
    });
    expect(toast.info).toHaveBeenCalledWith(
      'These people got work in the meantime and were not fired: Grace, ghost.',
    );
  });

  it('says nothing more when everyone went, and stays open when the firing fails', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Open request={lounge} />);
    client.commandResults['staff.fireLounge'] = Fail(new OfficeFailure({ name: 'StorageFailure' }));
    await screen.findByRole('dialog', { name: 'Fire the person in the lounge?' });
    vi.mocked(toast.info).mockClear();

    // Act
    await user.click(screen.getByRole('button', { name: 'Fire 1 person' }));

    // Assert
    expect({
      toasts: vi.mocked(toast.info).mock.calls,
      open: screen.queryByRole('dialog') !== null,
    }).toEqual({
      toasts: [],
      open: true,
    });
  });

  it('cannot fire an empty lounge', async () => {
    // Act
    renderWithOffice(<Open request={lounge} />, { snapshot: aSnapshot({ tasks: [aTask()] }) });

    // Assert
    await screen.findByRole('dialog', { name: 'Fire the 0 people in the lounge?' });
    expect(screen.getByRole('button', { name: 'Fire 0 people' })).toBeDisabled();
  });
});

describe('CloseTaskDialog', () => {
  it('names the person hired for the task alone, and stays open when closing fails', async () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [aTask({ status: 'idle' })],
      agentTypes: [anAgentType({ temporary: true })],
    });
    const { user, client } = renderWithOffice(
      <Open request={{ kind: 'closeTask', taskId: 'task-1' }} />,
      { snapshot },
    );
    client.commandResults['tasks.close'] = Fail(new OfficeFailure({ name: 'StorageFailure' }));
    const dialog = await screen.findByRole('dialog', { name: 'Close “Fix the VAT rounding”?' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Close the task' }));

    // Assert
    expect({ said: dialog.textContent, open: dialog.isConnected }).toEqual({
      said: expect.stringContaining('Ada was hired for this task alone and leaves with it'),
      open: true,
    });
  });

  it('says the person leaves with the task by their own type, even when the task’s type is another', async () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [aPerson({ agentTypeId: 'one-off' })],
      tasks: [aTask({ status: 'idle', agentTypeId: 'software-engineer' })],
      agentTypes: [
        anAgentType(),
        anAgentType({ id: 'one-off', title: 'One-off', temporary: true }),
      ],
    });

    // Act
    renderWithOffice(<Open request={{ kind: 'closeTask', taskId: 'task-1' }} />, { snapshot });

    // Assert
    const dialog = await screen.findByRole('dialog', { name: 'Close “Fix the VAT rounding”?' });
    expect(dialog.textContent).toContain('Ada was hired for this task alone and leaves with it');
  });

  it('says nobody leaves when the task’s type is for one task but its person’s is not, or its person is gone', async () => {
    // Arrange
    const copy = { taskId: 'task-1', source: '/work/api', path: '/office/copies/task-1/files' };
    const types = [
      anAgentType(),
      anAgentType({ id: 'one-off', title: 'One-off', temporary: true }),
    ];
    const onAnotherType = aSnapshot({
      tasks: [aTask({ status: 'idle', agentTypeId: 'one-off', copy })],
      agentTypes: types,
    });
    const gone = aSnapshot({
      staff: [],
      tasks: [aTask({ status: 'idle', agentTypeId: 'one-off', copy })],
      agentTypes: types,
    });

    // Act
    const said: (string | null)[] = [];
    for (const snapshot of [onAnotherType, gone]) {
      const { unmount } = renderWithOffice(
        <Open request={{ kind: 'closeTask', taskId: 'task-1' }} />,
        { snapshot },
      );
      said.push(
        (await screen.findByRole('dialog', { name: 'Close “Fix the VAT rounding”?' })).textContent,
      );
      unmount();
    }

    // Assert
    expect(said.map((text) => text?.includes('hired for this task alone'))).toEqual([false, false]);
  });

  it('says a task’s own copy is deleted with it, and its unaccepted changes lost', async () => {
    // Arrange
    const copy = { taskId: 'task-1', source: '/work/api', path: '/office/copies/task-1/files' };
    const snapshot = aSnapshot({ tasks: [aTask({ status: 'idle', copy })] });

    // Act
    renderWithOffice(<Open request={{ kind: 'closeTask', taskId: 'task-1' }} />, { snapshot });

    // Assert
    const dialog = await screen.findByRole('dialog', { name: 'Close “Fix the VAT rounding”?' });
    expect(dialog.textContent).toContain(
      'Its own copy of the floor folder is deleted: changes not accepted in Review are lost.',
    );
    expect(dialog.textContent).not.toContain('hired for this task alone');
  });

  it('shows nothing for a task that is gone', () => {
    // Act
    renderWithOffice(<Open request={{ kind: 'closeTask', taskId: 'nope' }} />, {
      snapshot: aSnapshot(),
    });

    // Assert
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
