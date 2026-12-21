import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { screen, waitFor, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, anAgentType, anApp, aSnapshot, aTask } from '../../../../test/fixtures';
import { LAST_FLOOR_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { LibraryPage } from './LibraryPage';

const PREVIEW = {
  name: 'release-notes',
  title: 'Release notes',
  description: 'Collects merged work into the next release notes.',
  page: 'page.html',
  lead: 'software-engineer',
  instructions: '',
  commands: [
    { name: 'refresh', title: 'Refresh', run: 'npm run notes', state: true },
    { name: 'publish', title: 'Publish', run: 'npm run publish', state: false },
  ],
};

function renderApps(
  options: {
    client?: FakeOfficeClient;
    apps?: ReturnType<typeof anApp>[];
    tasks?: ReturnType<typeof aTask>[];
  } = {},
) {
  const client = options.client ?? new FakeOfficeClient();
  const rendered = renderWithOffice(<LibraryPage />, {
    client,
    route: '/library?tab=apps',
    snapshot: aSnapshot({
      agentTypes: [anAgentType({ id: 'software-engineer', title: 'Software Engineer' })],
      apps: options.apps ?? [],
      tasks: options.tasks ?? [],
    }),
  });
  return { ...rendered, client };
}

/** What the page asked of the office's apps; the Library asks other things on its own. */
const appCommands = (client: FakeOfficeClient) =>
  client.commands.filter((command) => command.name.startsWith('apps.'));

const grant = (name: string) => screen.getByRole('switch', { name });

/** Opens the form that installs an app from a folder: the manual way in, beside writing one with an agent. */
async function openInstall(user: ReturnType<typeof renderApps>['user']) {
  await user.click(screen.getByRole('button', { name: 'Install from a folder' }));
}

describe('AppsTab', () => {
  it('installs an app from a folder after showing everything it may do, each with a switch', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.inspect'] = Ok(PREVIEW);
    const { user } = renderApps({ client });
    const empty = screen.getByText(/No apps yet/).textContent;
    await openInstall(user);
    await user.type(screen.getByLabelText('App folder'), ' /apps/notes ');
    await user.click(screen.getByRole('button', { name: 'Look at it' }));
    const list = screen.getByRole('list', { name: 'What Release notes may do' });

    // Act
    const shown = within(list)
      .getAllByRole('switch')
      .map((each) => [each.getAttribute('aria-checked'), each.closest('li')?.textContent]);
    await user.click(grant('Run “Publish”'));
    await user.click(grant('Let people use it'));
    await user.click(grant('Show its page'));
    await user.click(grant('Ask its lead'));
    await user.click(grant('Show its page'));
    await user.click(grant('Ask its lead'));
    await user.click(grant('Run “Publish”'));
    await user.click(grant('Run “Refresh”'));
    await user.click(screen.getByRole('button', { name: 'Install' }));

    // Assert
    expect({
      empty,
      shown,
      sent: appCommands(client).map((command) => [command.name, command.input]),
    }).toEqual({
      empty: 'No apps yet. Create one: describe it and a person on the floor makes it.',
      shown: [
        [
          'true',
          'Run “Refresh”Runs npm run notes in the floor’s folder, with no model; what it prints becomes the app’s state.',
        ],
        ['true', 'Run “Publish”Runs npm run publish in the floor’s folder, with no model.'],
        ['true', 'Show its pageIn the app’s screen. The page cannot reach the network.'],
        [
          'true',
          'Ask its leadWork that needs judgment becomes a task for its lead (Software Engineer).',
        ],
        [
          'false',
          'Let people use itPeople on the floor can run the commands switched on through their tools.',
        ],
        [
          'false',
          'Let automations run itAn automation can run one of its commands before each round.',
        ],
      ],
      sent: [
        ['apps.inspect', { folder: '/apps/notes' }],
        [
          'apps.install',
          {
            floorId: 'floor-1',
            folder: '/apps/notes',
            grants: {
              page: true,
              lead: true,
              tools: true,
              automations: false,
              commands: ['publish'],
            },
          },
        ],
      ],
    });
    expect(screen.queryByRole('form', { name: 'Install an app from a folder' })).toBeNull();
  });

  it('says which commands start its lead with what they print, and the other types it may hand work to', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.inspect'] = Ok({
      ...PREVIEW,
      leads: ['software-engineer', 'tester'],
      commands: [
        { name: 'start', title: 'Start', run: 'node board.mjs start', state: false, lead: true },
        { name: 'show', title: 'Show', run: 'node board.mjs', state: true, lead: true },
      ],
    });
    const { user } = renderApps({ client });
    await openInstall(user);
    await user.type(screen.getByLabelText('App folder'), '/apps/board');

    // Act
    await user.click(screen.getByRole('button', { name: 'Look at it' }));

    // Assert
    expect(
      [grant('Run “Start”'), grant('Run “Show”'), grant('Ask its lead')].map(
        (each) => each.closest('li')?.textContent,
      ),
    ).toEqual([
      'Run “Start”Runs node board.mjs start in the floor’s folder, with no model. What it prints starts its lead.',
      'Run “Show”Runs node board.mjs in the floor’s folder, with no model; what it prints becomes the app’s state. What it prints starts its lead.',
      'Ask its leadWork that needs judgment becomes a task for its lead (Software Engineer). A command that starts its lead may also hand work to: Software Engineer, tester. Commands marked to start the lead start a task with what they print, without asking.',
    ]);
  });

  it('stays when the folder does not read or the install fails, starts over when the folder changes, and cancels', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.inspect'] = Ok({ nothing: true });
    const { user } = renderApps({ client });
    await openInstall(user);
    await user.type(screen.getByLabelText('App folder'), '/apps/x');

    // Act
    await user.click(screen.getByRole('button', { name: 'Look at it' }));
    const unread = screen.queryByRole('list', { name: /may do/ });
    client.commandResults['apps.inspect'] = Ok({
      ...PREVIEW,
      page: undefined,
      lead: 'pilot',
      commands: [],
    });
    await user.click(screen.getByRole('button', { name: 'Look at it' }));
    const switches = within(screen.getByRole('list', { name: /may do/ }))
      .getAllByRole('switch')
      .map((each) => each.closest('li')?.textContent);
    client.commandResults['apps.install'] = Fail(
      new OfficeFailure({ name: 'InvalidAppFailure', message: 'Taken.' }),
    );
    await user.click(screen.getByRole('button', { name: 'Install' }));
    const stayed = screen.getByRole('form', { name: 'Install an app from a folder' });
    await user.type(screen.getByLabelText('App folder'), 'y');
    const again = screen.getByRole('button', { name: 'Look at it' });
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Assert
    expect({ unread, switches, stayed: Boolean(stayed), again: Boolean(again) }).toEqual({
      unread: null,
      switches: ['Ask its leadWork that needs judgment becomes a task for its lead (pilot).'],
      stayed: true,
      again: true,
    });
    expect(screen.queryByRole('form', { name: 'Install an app from a folder' })).toBeNull();
  });

  it('installs nowhere while the office has no floor', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.inspect'] = Ok(PREVIEW);
    const { user } = renderWithOffice(<LibraryPage />, {
      client,
      route: '/library?tab=apps',
      snapshot: aSnapshot({ floors: [] }),
    });
    await openInstall(user);
    await user.type(screen.getByLabelText('App folder'), '/apps/notes');

    // Act
    await user.click(screen.getByRole('button', { name: 'Look at it' }));

    // Assert
    expect(screen.getByRole('button', { name: 'Install' }).hasAttribute('disabled')).toBe(true);
  });

  it('cancels from the grants and installs on the floor chosen', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.inspect'] = Ok(PREVIEW);
    const { user } = renderApps({ client });
    await openInstall(user);
    await user.type(screen.getByLabelText('App folder'), '/apps/notes');
    await user.selectOptions(screen.getByLabelText('Install on'), 'floor-1');
    await user.click(screen.getByRole('button', { name: 'Look at it' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Assert
    expect(screen.queryByRole('form', { name: 'Install an app from a folder' })).toBeNull();
  });

  it('shows each app with what it may do, changing a switch at once, and opens, installs again and removes it', async () => {
    // Arrange
    const { user, client } = renderApps({
      apps: [
        anApp(),
        anApp({
          id: 'app-2',
          title: 'Board',
          floorId: 'gone',
          commands: [],
          page: undefined,
          lead: undefined,
        }),
      ],
    });
    const card = screen.getByRole('listitem', { name: 'Release notes' });

    // Act
    const seen = {
      floor: within(card).getByText('On orders-api').textContent,
      folder: within(card).getByText('/apps/notes').textContent,
      board: within(screen.getByRole('listitem', { name: 'Board' })).queryAllByRole('switch')
        .length,
      copy: within(card).queryByRole('button', { name: 'Copy to floor' }),
    };
    await user.click(within(card).getByRole('switch', { name: 'Let automations run it' }));
    await user.click(within(card).getByRole('button', { name: 'Install again' }));
    await user.click(within(card).getByRole('button', { name: 'Delete' }));
    const confirm = within(card).getByRole('alert').textContent;
    await user.click(within(card).getByRole('button', { name: 'Cancel' }));
    await user.click(within(card).getByRole('button', { name: 'Delete' }));
    await user.click(within(card).getByRole('button', { name: 'Delete' }));
    await user.click(
      within(screen.getByRole('listitem', { name: 'Board' })).getByRole('button', { name: 'Open' }),
    );

    // Assert
    expect({
      ...seen,
      confirm,
      sent: appCommands(client).map((command) => [command.name, command.input]),
      dialog: screen.getByRole('dialog', { name: 'Board' }).textContent,
    }).toEqual({
      floor: 'On orders-api',
      folder: '/apps/notes',
      board: 1,
      copy: null,
      confirm: expect.stringContaining(
        'Delete Release notes? Its state and runs go with it; its folder stays.',
      ),
      sent: [
        [
          'apps.grant',
          {
            appId: 'app-1',
            grants: {
              page: true,
              lead: true,
              tools: true,
              automations: true,
              commands: ['refresh'],
            },
          },
        ],
        ['apps.reinstall', { appId: 'app-1' }],
        ['apps.remove', { appId: 'app-1' }],
      ],
      dialog: expect.stringContaining('No state yet.'),
    });
  });

  it('creates an app from a description, as a task on the floor chosen, and opens that task', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.create'] = Ok({ nothing: true });
    const { user } = renderApps({ client, tasks: [aTask({ id: 'task-9' })] });
    await user.click(screen.getByRole('button', { name: 'Write with an agent' }));
    const create = screen.getByRole('button', { name: 'Create' });
    const empty = create.hasAttribute('disabled');
    await user.type(
      screen.getByLabelText('What should the app do?'),
      '  A board of the open pull requests  ',
    );
    await user.selectOptions(screen.getByLabelText('Make it on'), 'floor-1');

    // Act
    await user.click(create);
    const stayed = screen.getByRole('form', { name: 'Create an app' });
    client.commandResults['apps.create'] = Ok({ taskId: 'task-9' });
    await user.click(create);
    await waitFor(() => expect(locationSpy.current).toBe('/floors/floor-1/tasks/task-9'));

    // Assert
    expect({
      empty,
      stayed: Boolean(stayed),
      sent: appCommands(client).map((command) => [command.name, command.input]),
      url: locationSpy.current,
    }).toEqual({
      empty: true,
      stayed: true,
      sent: [
        ['apps.create', { floorId: 'floor-1', request: 'A board of the open pull requests' }],
        ['apps.create', { floorId: 'floor-1', request: 'A board of the open pull requests' }],
      ],
      url: '/floors/floor-1/tasks/task-9',
    });
  });

  it('cancels creating an app, and creates nowhere while the office has no floor', async () => {
    // Arrange
    const { user } = renderWithOffice(<LibraryPage />, {
      route: '/library?tab=apps',
      snapshot: aSnapshot({ floors: [] }),
    });
    await user.click(screen.getByRole('button', { name: 'Write with an agent' }));
    await user.type(screen.getByLabelText('What should the app do?'), 'A board');

    // Act
    const disabled = screen.getByRole('button', { name: 'Create' }).hasAttribute('disabled');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Assert
    expect({ disabled, form: screen.queryByRole('form', { name: 'Create an app' }) }).toEqual({
      disabled: true,
      form: null,
    });
  });

  it('makes an app global or not, and copies it to a floor without an app of its name', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderWithOffice(<LibraryPage />, {
      client,
      route: '/library?tab=apps',
      snapshot: aSnapshot({
        floors: [
          aFloor(),
          aFloor({ id: 'floor-2', name: 'web' }),
          aFloor({ id: 'floor-3', name: 'docs' }),
        ],
        apps: [
          anApp(),
          anApp({ id: 'app-2', name: 'board', title: 'Board', global: true }),
          anApp({ id: 'app-3', floorId: 'floor-3', title: 'Docs notes' }),
        ],
      }),
    });
    const notes = screen.getByRole('listitem', { name: 'Release notes' });
    const board = screen.getByRole('listitem', { name: 'Board' });

    // Act
    const seen = {
      badge: within(board).getByText('On every floor').textContent,
      made: within(board).getByText(/Made on orders-api/).textContent,
      boardCopy: within(board).queryByRole('button', { name: 'Copy to floor' }),
    };
    await user.click(within(notes).getByRole('switch', { name: 'Global app' }));
    await user.click(within(board).getByRole('switch', { name: 'Global app' }));
    await user.click(within(notes).getByRole('button', { name: 'Copy to floor' }));
    const targets = screen.getAllByRole('menuitem').map((item) => item.textContent);
    await user.click(screen.getByRole('menuitem', { name: 'Copy to web' }));

    // Assert
    expect({
      ...seen,
      targets,
      sent: appCommands(client).map((command) => [command.name, command.input]),
    }).toEqual({
      badge: 'On every floor',
      made: 'Made on orders-api · /apps/notes',
      boardCopy: null,
      targets: ['Copy to web'],
      sent: [
        ['apps.setGlobal', { appId: 'app-1', global: true }],
        ['apps.setGlobal', { appId: 'app-2', global: false }],
        ['apps.copy', { appId: 'app-1', floorId: 'floor-2' }],
      ],
    });
  });

  it('creates a global app, made by a person on the floor chosen, and waits for the office to show its task', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.create'] = Ok({ taskId: 'task-9' });
    const { user } = renderApps({ client });
    await user.click(screen.getByRole('button', { name: 'Write with an agent' }));
    await user.type(screen.getByLabelText('What should the app do?'), 'A changelog board');

    // Act
    await user.click(screen.getByRole('switch', { name: 'Global app' }));
    const label = screen.getByLabelText('A person on this floor makes it').id;
    await user.click(screen.getByRole('button', { name: 'Create' }));

    // Assert
    expect({
      label,
      sent: appCommands(client).map((command) => command.input),
      waiting: screen.getByRole('button', { name: 'Starting…' }).hasAttribute('disabled'),
      url: locationSpy.current,
    }).toEqual({
      label: 'app-floor',
      sent: [{ floorId: 'floor-1', request: 'A changelog board', global: true }],
      waiting: true,
      url: '/library?tab=apps',
    });
  });

  it('starts the create form on the floor shown last, without the folder link the header now has, and makes a global app there, then opens its task', async () => {
    // Arrange
    localStorage.setItem(LAST_FLOOR_KEY, 'floor-2');
    const client = new FakeOfficeClient();
    client.commandResults['apps.create'] = Ok({ taskId: 'task-9' });
    const { user } = renderWithOffice(<LibraryPage />, {
      client,
      route: '/library?tab=apps',
      snapshot: aSnapshot({
        floors: [aFloor(), aFloor({ id: 'floor-2', name: 'web' })],
        tasks: [aTask({ id: 'task-9', floorId: 'floor-2' })],
      }),
    });
    await user.click(screen.getByRole('button', { name: 'Write with an agent' }));
    const form = screen.getByRole('form', { name: 'Create an app' });
    const floor = within(form).getByLabelText<HTMLSelectElement>('Make it on').value;
    const folder = Boolean(within(form).queryByRole('button', { name: /Install from a folder/ }));
    await user.type(within(form).getByLabelText('What should the app do?'), 'A changelog board');
    await user.click(within(form).getByRole('switch', { name: 'Global app' }));

    // Act
    await user.click(within(form).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(locationSpy.current).toBe('/floors/floor-2/tasks/task-9'));

    // Assert
    expect({ floor, folder, sent: appCommands(client).map((command) => command.input) }).toEqual({
      floor: 'floor-2',
      folder: false,
      sent: [{ floorId: 'floor-2', request: 'A changelog board', global: true }],
    });
  });

  it('puts writing an app with an agent first and highlighted, and installing one from a folder after it', () => {
    // Act
    renderApps();

    // Assert
    const agent = screen.getByRole('button', { name: 'Write with an agent' });
    const manual = screen.getByRole('button', { name: 'Install from a folder' });
    expect({
      first: Boolean(agent.compareDocumentPosition(manual) & Node.DOCUMENT_POSITION_FOLLOWING),
      agent: agent.className.includes('bg-primary'),
      manual: manual.className.includes('bg-background'),
    }).toEqual({ first: true, agent: true, manual: true });
  });

  it('changes an app with an agent, as a task on its floor, and opens that task', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.change'] = Ok({ nothing: true });
    const { user } = renderApps({ client, apps: [anApp()], tasks: [aTask({ id: 'task-9' })] });
    await user.click(screen.getByRole('button', { name: 'Change Release notes with an agent' }));
    const form = within(screen.getByRole('form', { name: 'Change Release notes with an agent' }));
    const hint = form.getByText(/A person on orders-api changes the app’s folder/).isConnected;
    const submit = form.getByRole('button', { name: 'Change it' });
    const empty = submit.hasAttribute('disabled');
    await user.type(form.getByLabelText('What should change?'), '  Add a publish button  ');

    // Act
    await user.click(submit);
    const stayed = Boolean(
      screen.queryByRole('form', { name: 'Change Release notes with an agent' }),
    );
    client.commandResults['apps.change'] = Ok({ taskId: 'task-9' });
    await user.click(submit);
    await waitFor(() => expect(locationSpy.current).toBe('/floors/floor-1/tasks/task-9'));

    // Assert
    expect({
      hint,
      empty,
      stayed,
      sent: appCommands(client).map((command) => [command.name, command.input]),
    }).toEqual({
      hint: true,
      empty: true,
      stayed: true,
      sent: [
        ['apps.change', { appId: 'app-1', request: 'Add a publish button' }],
        ['apps.change', { appId: 'app-1', request: 'Add a publish button' }],
      ],
    });
  });

  it('cancels changing an app, and names the floor by its id when the office no longer shows it', async () => {
    // Arrange
    const { user } = renderApps({ apps: [anApp({ floorId: 'floor-gone' })] });
    await user.click(screen.getByRole('button', { name: 'Change Release notes with an agent' }));
    const hint = screen.getByText(/A person on floor-gone changes/).isConnected;

    // Act
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Assert
    expect({
      hint,
      form: screen.queryByRole('form', { name: 'Change Release notes with an agent' }),
    }).toEqual({ hint: true, form: null });
  });

  it('installs an app from a folder on every floor', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.inspect'] = Ok(PREVIEW);
    const { user } = renderApps({ client });
    await openInstall(user);
    await user.type(screen.getByLabelText('App folder'), '/apps/notes');
    await user.click(screen.getByRole('switch', { name: 'Global app' }));
    await user.click(screen.getByRole('button', { name: 'Look at it' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Install' }));

    // Assert
    expect({
      label: Boolean(screen.queryByLabelText('Made on')),
      sent: appCommands(client).at(-1),
    }).toEqual({
      label: false,
      sent: {
        name: 'apps.install',
        input: expect.objectContaining({ floorId: 'floor-1', folder: '/apps/notes', global: true }),
      },
    });
  });
});
