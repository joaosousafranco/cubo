import type { AppView, OfficeSnapshot, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, waitFor, within } from '@testing-library/react';
import { toast } from 'sonner';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, anApp, aPerson, aSnapshot, aStateMark, aTask } from '../../../../test/fixtures';
import { flushPromises } from '../../../../test/flush';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { FloorWall } from './FloorWall';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));

const WALL_KEY = 'cubo.floorWall';
const PLAN = [
  { content: 'Read', status: 'completed', priority: 'medium' },
  { content: 'Fix', status: 'in_progress', priority: 'medium' },
] as const;

const FLOOR_B = aFloor({ id: 'b', name: 'B' });
const FLOORS = [aFloor({ id: 'a', name: 'A' }), FLOOR_B, aFloor({ id: 'c', name: 'C' })];
const BOARD = anApp({ id: 'board-a', floorId: 'a', name: 'pr-board', title: 'PR board' });

/** The wall of floor B, among floors A, B and C with these apps. */
function renderFloorB(apps: AppView[], client = new FakeOfficeClient(), tasks: TaskView[] = []) {
  const snapshot = aSnapshot({ floors: FLOORS, apps, tasks });
  return renderWithOffice(<FloorWall floor={FLOOR_B} />, { snapshot, client });
}

const addButton = () => screen.getByRole('button', { name: 'Add an app to the wall' });
const menuItems = () =>
  screen
    .getAllByRole('menuitem')
    .map((item) => item.getAttribute('aria-label') ?? item.textContent);
const focusedEntry = () =>
  document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent;
const emitSnapshot = (client: FakeOfficeClient, snapshot: OfficeSnapshot) =>
  act(() => client.emit({ type: 'snapshot', snapshot }));

function renderWall(tasks: TaskView[], apps: AppView[] = []) {
  const snapshot = aSnapshot({
    staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui' })],
    tasks,
    apps,
  });
  return renderWithOffice(<FloorWall floor={aFloor()} />, { snapshot });
}

describe('FloorWall', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('lists the hand-overs and who works together', () => {
    // Act
    renderWall([
      aTask({ status: 'working', plan: PLAN }),
      aTask({
        id: 'sub',
        staffId: 'staff-2',
        parentTaskId: 'task-1',
        status: 'working',
        title: 'Test it',
      }),
    ]);

    // Assert
    const wall = screen.getByRole('region', { name: 'The wall' });
    expect({
      handoff: within(wall).getByText('Ada hands “Test it” to Rui').isConnected,
      huddle: within(wall).getByText('At the table: Ada, Rui, on “Fix the VAT rounding”')
        .isConnected,
    }).toEqual({ handoff: true, huddle: true });
  });

  it('shows each app of the floor as a screen with its state, opening its screen', async () => {
    // Arrange
    const snapshot = aSnapshot({
      apps: [
        anApp({
          stateMark: aStateMark('v2: 3 changes'),
          grants: { ...anApp().grants, page: false },
        }),
        anApp({ id: 'app-2', title: 'Board' }),
        anApp({ id: 'app-3', title: 'Elsewhere', floorId: 'floor-2' }),
      ],
    });
    const { user } = renderWithOffice(<FloorWall floor={aFloor()} />, { snapshot });
    const screens = screen.getByRole('region', { name: 'Screens' });

    // Act
    const shown = within(screens)
      .getAllByRole('button', { name: /^Open / })
      .map((button) => button.textContent);
    await user.click(within(screens).getByRole('button', { name: 'Open Release notes' }));

    // Assert
    expect({
      shown,
      dialog: screen.getByRole('dialog', { name: 'Release notes' }).isConnected,
    }).toEqual({
      shown: ['Release notesv2: 3 changes', 'BoardNo state yet.'],
      dialog: true,
    });
  });

  it('explains every cue in its legend, and every sign beside a person in the same colours as every look', async () => {
    // Arrange
    const { user } = renderWall([]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Legend' }));

    // Assert
    const legend = await screen.findByRole('dialog');
    expect({
      title: within(legend).getByRole('heading').textContent,
      cues: within(legend).getAllByRole('listitem').length,
      signs: within(within(legend).getByRole('list', { name: 'Signs beside each person' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    }).toEqual({
      title: 'What the floor shows',
      cues: 21,
      signs: [
        'Needs you',
        'Failed',
        'Ready for review',
        'Working',
        'Queued',
        'Delivered',
        'Stopped',
        'Closed',
        'No task',
        'typing',
        'reading',
        'running a command',
        'in a browser',
        'monitoring',
      ],
    });
  });

  it('names every sign state in Portuguese, as every view does', async () => {
    // Arrange
    const { user } = renderWall([]);
    await act(() => i18n.changeLanguage('pt-PT'));

    // Act
    await user.click(screen.getByRole('button', { name: /^Legenda/ }));

    // Assert
    const legend = await screen.findByRole('dialog');
    expect(
      within(within(legend).getByRole('list', { name: /^Sinais/ }))
        .getAllByRole('listitem')
        .slice(0, 9)
        .map((item) => item.textContent),
    ).toEqual([
      'Precisa de si',
      'Falhou',
      'Pronto para revisão',
      'A trabalhar',
      'Na fila',
      'Entregue',
      'Parado',
      'Fechado',
      'Sem tarefa',
    ]);
  });

  it('hides and shows the wall, and remembers it', async () => {
    // Arrange
    const { user } = renderWall([], [anApp()]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Hide the wall' }));
    const hidden = {
      screens: screen.queryByRole('region', { name: 'Screens' }),
      kept: localStorage.getItem(WALL_KEY),
    };
    await user.click(screen.getByRole('button', { name: 'Show the wall' }));

    // Assert
    expect({ hidden, shown: screen.getByRole('region', { name: 'Screens' }).isConnected }).toEqual({
      hidden: { screens: null, kept: 'closed' },
      shown: true,
    });
  });

  it('opens hidden when it was hidden last time', () => {
    // Arrange
    localStorage.setItem(WALL_KEY, 'closed');

    // Act
    renderWall([], [anApp()]);

    // Assert
    expect(screen.queryByRole('region', { name: 'Screens' })).toBeNull();
  });

  it('shows only the legend and the add button when nothing is going on, with no way to collapse it', () => {
    // Act
    renderWall([]);

    // Assert
    expect({
      wall: screen.getByRole('region', { name: 'The wall' }).isConnected,
      legend: screen.getByRole('button', { name: 'Legend' }).isConnected,
      add: addButton().isConnected,
      toggle: screen.queryByRole('button', { name: 'Hide the wall' }),
    }).toEqual({ wall: true, legend: true, add: true, toggle: null });
  });

  it('copies an app of another floor onto this one, and then offers it no more', async () => {
    // Arrange
    vi.mocked(toast.error).mockClear();
    const client = new FakeOfficeClient();
    const { user } = renderFloorB([BOARD], client);
    await user.click(addButton());
    const offered = menuItems();

    // Act
    await user.click(screen.getByRole('menuitem', { name: 'PR board · from A' }));
    const copy = { ...BOARD, id: 'board-b', floorId: 'b' };
    emitSnapshot(client, aSnapshot({ floors: FLOORS, apps: [BOARD, copy] }));
    const tiles = within(screen.getByRole('region', { name: 'Screens' }))
      .getAllByRole('button', { name: /^Open / })
      .map((button) => button.textContent);
    await user.click(addButton());

    // Assert
    expect({
      offered,
      sent: client.commands.map((command) => [command.name, command.input]),
      tiles,
      after: menuItems(),
      errors: vi.mocked(toast.error).mock.calls,
    }).toEqual({
      offered: ['PR board · from A', 'Create an app…', 'Manage in Library'],
      sent: [['apps.copy', { appId: 'board-a', floorId: 'b' }]],
      tiles: ['PR boardNo state yet.'],
      after: ['Create an app…', 'Manage in Library'],
      errors: [],
    });
  });

  it('offers the same app from each floor that has it, but nothing whose name this floor or every floor has', async () => {
    // Arrange
    const { user } = renderFloorB([
      BOARD,
      { ...BOARD, id: 'board-c', floorId: 'c' },
      anApp({ id: 'notes-a', floorId: 'a', name: 'notes', title: 'Notes' }),
      anApp({ id: 'notes-b', floorId: 'b', name: 'notes', title: 'Notes' }),
      anApp({ id: 'global', floorId: 'c', name: 'everywhere', title: 'Everywhere', global: true }),
    ]);

    // Act
    await user.click(addButton());

    // Assert
    expect(menuItems()).toEqual([
      'PR board · from A',
      'PR board · from C',
      'Create an app…',
      'Manage in Library',
    ]);
  });

  it('says when there is nothing to copy, and still leads to the Library', async () => {
    // Arrange
    const { user } = renderFloorB([]);
    await user.click(addButton());
    const nothing = screen.getByText('No apps on other floors to copy').isConnected;

    // Act
    await user.click(screen.getByRole('menuitem', { name: 'Manage in Library' }));

    // Assert
    expect({ nothing, url: locationSpy.current }).toEqual({
      nothing: true,
      url: '/library?tab=apps',
    });
  });

  it('shows the office’s error when the copy fails, adds no screen, and the menu still works', async () => {
    // Arrange
    vi.mocked(toast.error).mockClear();
    const client = new FakeOfficeClient();
    client.commandResults['apps.copy'] = Fail(
      new OfficeFailure({ name: 'InvalidAppFailure', message: 'Taken.' }),
    );
    const { user } = renderFloorB([BOARD], client);
    await user.click(addButton());

    // Act
    await user.click(screen.getByRole('menuitem', { name: 'PR board · from A' }));
    await user.click(addButton());

    // Assert
    expect({
      errors: vi.mocked(toast.error).mock.calls.length,
      screens: screen.queryByRole('region', { name: 'Screens' }),
      menu: menuItems(),
    }).toEqual({
      errors: 1,
      screens: null,
      menu: ['PR board · from A', 'Create an app…', 'Manage in Library'],
    });
  });

  it('sends one copy for a second pick while the first runs, and offers the copy again once it answers', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.heldCommands.add('apps.copy');
    const { user } = renderFloorB([BOARD], client);
    const entry = () => screen.getByRole('menuitem', { name: 'PR board · from A' });
    await user.click(addButton());
    await user.click(entry());

    // Act
    await user.click(addButton());
    const whileCopying = entry().getAttribute('aria-disabled');
    await user.click(entry());
    await user.keyboard('{Escape}');
    await act(async () => client.releaseCommands());
    await user.click(addButton());
    const afterwards = entry().getAttribute('aria-disabled');

    // Assert
    expect({
      sent: client.commands.filter(({ name }) => name === 'apps.copy').length,
      whileCopying,
      afterwards,
    }).toEqual({ sent: 1, whileCopying: 'true', afterwards: null });
  });

  it('says the copy failed when sending it throws, and offers the copy again', async () => {
    // Arrange
    vi.mocked(toast.error).mockClear();
    const client = new FakeOfficeClient();
    vi.spyOn(client, 'command').mockRejectedValueOnce(new Error('Connection lost.'));
    const { user } = renderFloorB([BOARD], client);
    const entry = () => screen.getByRole('menuitem', { name: 'PR board · from A' });
    await user.click(addButton());

    // Act
    await user.click(entry());
    await user.click(addButton());

    // Assert
    expect({
      errors: vi.mocked(toast.error).mock.calls,
      afterwards: entry().getAttribute('aria-disabled'),
    }).toEqual({ errors: [["Couldn't copy the app. Try again."]], afterwards: null });
  });

  it('copies an app with commands and no page by keyboard alone, and its screen opens its commands', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const commandsOnly = { ...BOARD, page: undefined, grants: { ...BOARD.grants, page: false } };
    const { user } = renderFloorB([commandsOnly], client);

    // Act
    await user.tab();
    await user.tab();
    const focused = document.activeElement?.getAttribute('aria-label');
    await user.keyboard('{Enter}');
    await flushPromises();
    const first = focusedEntry();
    await user.keyboard('{ArrowDown}');
    await flushPromises();
    const next = focusedEntry();
    await user.keyboard('{ArrowUp}');
    await flushPromises();
    await user.keyboard('{Enter}');
    const closed = screen.queryByRole('menu');
    emitSnapshot(
      client,
      aSnapshot({
        floors: FLOORS,
        apps: [commandsOnly, { ...commandsOnly, id: 'copy', floorId: 'b' }],
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Open PR board' }));

    // Assert
    const dialog = screen.getByRole('dialog', { name: 'PR board' });
    expect({
      focused,
      highlighted: [first, next],
      closed,
      sent: client.commands
        .filter((command) => command.name === 'apps.copy')
        .map((command) => command.input),
      commands: within(within(dialog).getByRole('list', { name: 'Commands' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent?.startsWith('Refresh')),
    }).toEqual({
      focused: 'Add an app to the wall',
      highlighted: ['PR board · from A', 'Create an app…'],
      closed: null,
      sent: [{ appId: 'board-a', floorId: 'b' }],
      commands: [true, false],
    });
  });

  it('fits the add menu to the room on screen and scrolls it, with each copy’s floor on a line of its own', async () => {
    // Arrange
    const { user } = renderFloorB([BOARD]);

    // Act
    await user.click(addButton());

    // Assert
    const menu = screen.getByRole('menu');
    const entry = screen.getByRole('menuitem', { name: 'PR board · from A' });
    expect({
      fits: menu.classList.contains('max-h-(--radix-dropdown-menu-content-available-height)'),
      scrolls: menu.classList.contains('overflow-y-auto'),
      icon: entry.querySelector('svg')?.classList.contains('shrink-0'),
      title: within(entry).getByText('PR board').classList.contains('truncate'),
      floor: within(entry).getByText('from A').classList.contains('truncate'),
    }).toEqual({ fits: true, scrolls: true, icon: true, title: true, floor: true });
  });

  it('scrolls the wall’s body inside its own height, so its header stays in sight', () => {
    // Act
    renderWall([], [anApp()]);

    // Assert
    const wall = screen.getByRole('region', { name: 'The wall' });
    const body = screen.getByRole('region', { name: 'Screens' }).parentElement;
    expect({
      wall: wall.classList.contains('min-h-0'),
      header: wall.firstElementChild?.classList.contains('shrink-0'),
      body: ['min-h-0', 'overflow-y-auto'].map((name) => body?.classList.contains(name)),
    }).toEqual({ wall: true, header: true, body: [true, true] });
  });

  it('gives focus back to the add button when the create dialog closes with Escape', async () => {
    // Arrange
    const { user } = renderFloorB([]);
    await user.click(addButton());
    await user.click(screen.getByRole('menuitem', { name: 'Create an app…' }));

    // Act
    await user.keyboard('{Escape}');

    // Assert
    expect({
      dialog: screen.queryByRole('dialog'),
      focused: document.activeElement === addButton(),
    }).toEqual({
      dialog: null,
      focused: true,
    });
  });

  it('gives focus back to the add button when the create dialog, opened by keyboard, is cancelled', async () => {
    // Arrange
    const { user } = renderFloorB([]);
    act(() => addButton().focus());
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');

    // Act
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Assert
    expect({
      dialog: screen.queryByRole('dialog'),
      focused: document.activeElement === addButton(),
    }).toEqual({
      dialog: null,
      focused: true,
    });
  });

  it('closes the add menu with Escape, running nothing', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderFloorB([BOARD], client);
    await user.click(addButton());

    // Act
    await user.keyboard('{Escape}');

    // Assert
    expect({ menu: screen.queryByRole('menu'), sent: client.commands }).toEqual({
      menu: null,
      sent: [],
    });
  });

  it('creates an app on this floor from the wall, and opens the task it starts', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['apps.create'] = Ok({ taskId: 'task-9' });
    const { user } = renderFloorB([], client, [aTask({ id: 'task-9', floorId: 'b' })]);
    await user.click(addButton());

    // Act
    await user.click(screen.getByRole('menuitem', { name: 'Create an app…' }));
    const dialog = screen.getByRole('dialog', { name: 'Create an app' });
    const floor = within(dialog).getByLabelText<HTMLSelectElement>('Make it on').value;
    const folder = within(dialog).queryByRole('button', { name: 'Install from a folder instead' });
    await user.type(
      within(dialog).getByLabelText('What should the app do?'),
      'A board of the open pull requests',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(locationSpy.current).toBe('/floors/b/tasks/task-9'));

    // Assert
    expect({
      floor,
      folder,
      sent: client.commands.map((command) => [command.name, command.input]),
      dialog: screen.queryByRole('dialog'),
    }).toEqual({
      floor: 'b',
      folder: null,
      sent: [['apps.create', { floorId: 'b', request: 'A board of the open pull requests' }]],
      dialog: null,
    });
  });

  it('cancels creating an app from the wall, running nothing', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderFloorB([], client);
    await user.click(addButton());
    await user.click(screen.getByRole('menuitem', { name: 'Create an app…' }));
    await user.type(screen.getByLabelText('What should the app do?'), 'A board');

    // Act
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    const dialog = screen.queryByRole('dialog');
    await user.click(addButton());

    // Assert
    expect({ dialog, sent: client.commands, menu: menuItems() }).toEqual({
      dialog: null,
      sent: [],
      menu: ['Create an app…', 'Manage in Library'],
    });
  });

  it('speaks Portuguese: the add button, the copy entry, the empty line and the create and Library entries', async () => {
    // Arrange
    const { user } = renderFloorB([BOARD]);
    await act(() => i18n.changeLanguage('pt-PT'));

    // Act
    await user.click(screen.getByRole('button', { name: 'Adicionar uma app à parede' }));
    const withApp = menuItems();
    const floorLine = within(screen.getByRole('menuitem', { name: 'PR board · de A' })).getByText(
      'de A',
    ).isConnected;
    await user.keyboard('{Escape}');
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect({ withApp, floorLine }).toEqual({
      withApp: ['PR board · de A', 'Criar uma app…', 'Gerir na Biblioteca'],
      floorLine: true,
    });
  });

  it('says in Portuguese when there is nothing to copy', async () => {
    // Arrange
    const { user } = renderFloorB([]);
    await act(() => i18n.changeLanguage('pt-PT'));

    // Act
    await user.click(screen.getByRole('button', { name: 'Adicionar uma app à parede' }));
    const line = screen.getByText('Não há apps noutros pisos para copiar').isConnected;
    await user.keyboard('{Escape}');
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect(line).toBe(true);
  });

  it('hangs an app on the wall and takes one down with the pin on its tile, keeping focus on the pin', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const apps = [anApp(), anApp({ id: 'app-2', title: 'Board', wallFloors: ['floor-1'] })];
    const { user } = renderWithOffice(<FloorWall floor={aFloor()} />, {
      snapshot: aSnapshot({ apps }),
      client,
    });
    const hang = screen.getByRole('button', { name: 'Hang Release notes on the wall' });

    // Act
    await user.click(hang);
    const focused = document.activeElement === hang;
    await user.click(screen.getByRole('button', { name: 'Take Board off the wall' }));

    // Assert
    expect({
      pressed: [
        hang.getAttribute('aria-pressed'),
        screen.getByRole('button', { name: /Board off/ }).ariaPressed,
      ],
      focused,
      count: screen.getByText('On the wall: 1 of 3').isConnected,
      sent: client.commands.map((command) => [command.name, command.input]),
    }).toEqual({
      pressed: ['false', 'true'],
      focused: true,
      count: true,
      sent: [
        ['apps.setOnWall', { appId: 'app-1', floorId: 'floor-1', onWall: true }],
        ['apps.setOnWall', { appId: 'app-2', floorId: 'floor-1', onWall: false }],
      ],
    });
  });

  it('says the wall is full on the pin of an app not on it, and sends nothing when it is pressed', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const apps = [
      ...['a', 'b', 'c'].map((id) => anApp({ id, title: `Screen ${id}`, wallFloors: ['floor-1'] })),
      anApp({ id: 'off', title: 'Spare' }),
    ];
    const { user } = renderWithOffice(<FloorWall floor={aFloor()} />, {
      snapshot: aSnapshot({ apps }),
      client,
    });
    const spare = screen.getByRole('button', {
      name: 'The wall is full, take a screen off first: Spare',
    });

    // Act
    await user.click(spare);

    // Assert
    expect({
      disabled: spare.getAttribute('aria-disabled'),
      takeDown: screen
        .getByRole('button', { name: 'Take Screen a off the wall' })
        .getAttribute('aria-disabled'),
      count: screen.getByText('On the wall: 3 of 3').isConnected,
      sent: client.commands,
    }).toEqual({ disabled: 'true', takeDown: 'false', count: true, sent: [] });
  });

  it('says in formal Portuguese on a blocked pin that the wall is full, naming the app once', async () => {
    // Arrange
    const apps = [
      ...['a', 'b', 'c'].map((id) => anApp({ id, title: `Screen ${id}`, wallFloors: ['floor-1'] })),
      anApp({ id: 'off', title: 'Spare' }),
    ];
    renderWithOffice(<FloorWall floor={aFloor()} />, { snapshot: aSnapshot({ apps }) });

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const named =
      screen.queryByRole('button', {
        name: 'A parede está cheia, tire primeiro um ecrã: Spare',
      }) !== null;
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect(named).toBe(true);
  });

  it('sends one change for a second press while the first is sent, and says when sending it throws', async () => {
    // Arrange
    vi.mocked(toast.error).mockClear();
    const client = new FakeOfficeClient();
    let fail: (error: Error) => void = () => undefined;
    vi.spyOn(client, 'command').mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    );
    const { user } = renderWithOffice(<FloorWall floor={aFloor()} />, {
      snapshot: aSnapshot({ apps: [anApp()] }),
      client,
    });
    const hang = screen.getByRole('button', { name: 'Hang Release notes on the wall' });

    // Act
    await user.click(hang);
    await user.click(hang);
    const busy = hang.getAttribute('aria-disabled');
    await act(async () => fail(new Error('offline')));

    // Assert
    await waitFor(() => expect(hang.getAttribute('aria-disabled')).toBe('false'));
    expect({
      busy,
      calls: vi.mocked(client.command).mock.calls.length,
      errors: vi.mocked(toast.error).mock.calls,
    }).toEqual({ busy: 'true', calls: 1, errors: [["Couldn't change the wall. Try again."]] });
  });

  it('speaks Portuguese on the pin and the count', async () => {
    // Arrange
    renderWithOffice(<FloorWall floor={aFloor()} />, { snapshot: aSnapshot({ apps: [anApp()] }) });

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));

    // Assert
    expect({
      pin: screen.getByRole('button', { name: 'Pendurar Release notes na parede' }).isConnected,
      count: screen.getByText('Na parede: 0 de 3').isConnected,
    }).toEqual({ pin: true, count: true });
  });
});
