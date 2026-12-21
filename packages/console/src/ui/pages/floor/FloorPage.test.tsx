import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import {
  aFloor,
  anApp,
  aPerson,
  aSnapshot,
  aStateMark,
  aTask,
  NOW,
} from '../../../../test/fixtures';
import { DOCK_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { readDock } from '../../components/dock/DockState';
import i18n from '../../i18n/i18n';
import { FloorPage } from './FloorPage';

/** Who the side pane follows, when it is open on the People pane: the name of the person whose tab is shown. */
function followed(snapshot: OfficeSnapshot): string | undefined {
  const dock = readDock(localStorage.getItem(DOCK_KEY));
  return dock.open && dock.pane === 'people'
    ? snapshot.staff.find((s) => s.id === dock.person)?.name
    : undefined;
}

const LOOK_KEY = 'cubo.floorLook';
const route = { route: '/floors/floor-1', path: '/floors/:floorId' };

const snapshot = aSnapshot({
  floors: [
    aFloor({
      departments: [
        {
          id: 'dep-1',
          name: 'Engineering',
          color: 'violet',
          defaultAgentTypeId: 'software-engineer',
        },
        { id: 'dep-2', name: 'Quality and assurance team', color: 'emerald' },
      ],
    }),
  ],
  staff: [
    aPerson(),
    aPerson({ id: 'staff-2', name: 'Grace' }),
    aPerson({ id: 'staff-3', name: 'Linus' }),
    aPerson({
      id: 'staff-4',
      name: 'Barbara',
      releaseAt: new Date(Date.now() + 20 * 60 * 60 * 1000).toISOString(),
    }),
  ],
  tasks: [
    aTask(),
    aTask({ id: 'task-2', staffId: 'staff-2', title: 'Answer me', status: 'waiting' }),
    aTask({ id: 'task-3', staffId: 'staff-3', title: 'Broken', status: 'failed' }),
  ],
});

const led = {
  ...snapshot,
  floors: snapshot.floors.map((floor) => ({
    ...floor,
    lead: { staffId: 'staff-2', since: '2026-12-01T10:00:00.000Z' },
  })),
};

describe('FloorPage', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('sends the reader home when the office has no floors', () => {
    // Act
    renderWithOffice(<FloorPage />, { ...route, snapshot: aSnapshot({ floors: [] }) });

    // Assert
    expect(locationSpy.current).toBe('/');
  });

  it.each([
    [aFloor({ git: { baseBranch: 'main' } }), 'git · main'],
    [aFloor({ git: {} }), 'git'],
    [aFloor(), 'not git'],
  ])('tells the floor’s folder and whether it is git in its menu', async (floor, tag) => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, {
      ...route,
      snapshot: aSnapshot({ floors: [floor] }),
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'orders-api' }));
    const menu = await screen.findByRole('menu');

    // Assert
    expect([
      within(menu).getByText('/work/orders-api').isConnected,
      within(menu).getByText(tag, { exact: true }).isConnected,
    ]).toEqual([true, true]);
  });

  it('shows the floor name on its menu button, whole in its tooltip, and no path or git tag beside it', () => {
    // Arrange
    const long = aFloor({
      name: 'a-floor-with-a-very-long-name-that-cannot-fit',
      git: { baseBranch: 'main' },
    });

    // Act
    renderWithOffice(<FloorPage />, { ...route, snapshot: aSnapshot({ floors: [long] }) });

    // Assert
    const trigger = screen.getByRole('button', {
      name: 'a-floor-with-a-very-long-name-that-cannot-fit',
    });
    expect({
      text: trigger.textContent,
      title: trigger.title,
      truncated: trigger.querySelector('.truncate')?.textContent,
      path: screen.queryByText('/work/orders-api'),
      git: screen.queryByText('git · main'),
    }).toEqual({
      text: 'a-floor-with-a-very-long-name-that-cannot-fit',
      title: 'a-floor-with-a-very-long-name-that-cannot-fit',
      truncated: 'a-floor-with-a-very-long-name-that-cannot-fit',
      path: null,
      git: null,
    });
  });

  it('opens the floor menu from the keyboard, moves through it with the arrows, and gives focus back on Escape', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
    const trigger = screen.getByRole('button', { name: 'orders-api' });
    trigger.focus();

    // Act
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    const first = document.activeElement?.textContent;
    await user.keyboard('{ArrowDown}');
    const second = document.activeElement?.textContent;
    await user.keyboard('{Escape}');

    // Assert
    expect({
      named: menu.getAttribute('aria-label') ?? menu.getAttribute('aria-labelledby') !== null,
      first,
      second,
      closed: screen.queryByRole('menu'),
      focused: document.activeElement === trigger,
    }).toEqual({
      named: true,
      first: 'Add department',
      second: 'Hire a floor director',
      closed: null,
      focused: true,
    });
  });

  it('opens the floor menu with Space too', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
    screen.getByRole('button', { name: 'orders-api' }).focus();

    // Act
    await user.keyboard(' ');

    // Assert
    expect(await screen.findByRole('menuitem', { name: 'Add department' })).toBeInTheDocument();
  });

  it('opens the floor menu with the down arrow, on its first item', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
    screen.getByRole('button', { name: 'orders-api' }).focus();

    // Act
    await user.keyboard('{ArrowDown}');

    // Assert
    expect(
      (await screen.findByRole('menu')).isConnected && document.activeElement?.textContent,
    ).toBe('Add department');
  });

  it('closes the floor menu opened with the mouse on Escape, and gives focus back to its button', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
    const trigger = screen.getByRole('button', { name: 'orders-api' });
    await user.click(trigger);
    await screen.findByRole('menu');

    // Act
    await user.keyboard('{Escape}');

    // Assert
    expect({
      menu: screen.queryByRole('menu'),
      focused: document.activeElement === trigger,
    }).toEqual({
      menu: null,
      focused: true,
    });
  });

  it('counts everyone in the lounge on its menu item, and fires nobody until the firing is confirmed', async () => {
    // Arrange
    const crowded = {
      ...snapshot,
      staff: [...snapshot.staff, aPerson({ id: 'staff-9', name: 'Ida' })],
    };
    const { user, client } = renderWithOffice(<FloorPage />, { ...route, snapshot: crowded });
    await user.click(screen.getByRole('button', { name: 'orders-api' }));
    const item = await screen.findByRole('menuitem', { name: /Fire everyone in the lounge/ });
    const count = item.textContent;

    // Act
    await user.click(item);
    const dialog = await screen.findByRole('dialog', { name: 'Fire the 2 people in the lounge?' });
    const asked = client.commands.filter((command) => command.name === 'staff.fireLounge');
    await user.click(within(dialog).getByRole('button', { name: 'Fire 2 people' }));

    // Assert
    expect({
      count,
      asked,
      fired: client.commands.filter((command) => command.name === 'staff.fireLounge'),
    }).toEqual({
      count: 'Fire everyone in the lounge2',
      asked: [],
      fired: [
        {
          name: 'staff.fireLounge',
          input: { floorId: 'floor-1', staffIds: ['staff-4', 'staff-9'] },
        },
      ],
    });
  });

  it('offers to hire a floor director while the floor has none', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
    await user.click(screen.getByRole('button', { name: 'orders-api' }));

    // Act
    await user.click(await screen.findByRole('menuitem', { name: 'Hire a floor director' }));

    // Assert
    expect(
      await screen.findByRole('dialog', { name: 'Hire a director for orders-api' }),
    ).toBeInTheDocument();
  });

  it('offers no second floor director', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: led });

    // Act
    await user.click(screen.getByRole('button', { name: 'orders-api' }));

    // Assert
    expect(
      within(await screen.findByRole('menu'))
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).not.toContain('Hire a floor director');
  });

  it('shows the floor menu in Portuguese', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
    act(() => {
      void i18n.changeLanguage('pt-PT');
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'orders-api' }));

    // Assert
    expect(
      within(await screen.findByRole('menu'))
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Adicionar departamento',
      'Contratar um diretor do piso',
      'Definições do piso',
      'Despedir todos os que estão na sala de descanso1',
    ]);
  });

  it('asks for a department on a floor without any', () => {
    // Act
    renderWithOffice(<FloorPage />, {
      ...route,
      snapshot: aSnapshot({ floors: [aFloor({ departments: [] })] }),
    });

    // Assert
    expect(
      screen.getByText('This floor has no departments yet. Add one to start hiring.'),
    ).toBeInTheDocument();
  });

  it('starts a new floor with its interview, reading the folder', async () => {
    // Act
    const { client } = renderWithOffice(<FloorPage />, {
      ...route,
      snapshot: aSnapshot({
        floors: [aFloor({ departments: [], interview: { state: 'pending' } })],
      }),
    });

    await settle();

    // Assert
    expect({
      title: screen.getByRole('heading', { name: 'Getting to know orders-api' }).isConnected,
      read: client.commands.map((command) => command.name),
    }).toEqual({ title: true, read: ['floors.interview', 'visitors.look'] });
  });

  it('explains what a floor is in its menu', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, {
      ...route,
      snapshot: aSnapshot({ floors: [aFloor({ departments: [] })] }),
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'orders-api' }));

    // Assert
    expect(
      within(await screen.findByRole('menu')).getByText(/A floor is a project folder/),
    ).toBeInTheDocument();
  });

  it('adds a department from the floor menu, its only place on the floor', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
    const before = screen.queryByRole('button', { name: 'Add department' });

    // Act
    await user.click(screen.getByRole('button', { name: 'orders-api' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Add department' }));

    // Assert
    expect([
      before,
      (await screen.findByRole('dialog', { name: 'Add a department' })).isConnected,
    ]).toEqual([null, true]);
  });

  it('opens the floor’s settings from the floor menu', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

    // Act
    await user.click(screen.getByRole('button', { name: 'orders-api' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Floor settings' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'orders-api settings' })).toBeInTheDocument();
  });

  it('fires the lounge from the floor menu, marked as danger with its count, after asking', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
    const before = screen.queryByRole('button', { name: /Fire everyone in the lounge/ });

    // Act
    await user.click(screen.getByRole('button', { name: 'orders-api' }));
    const item = await screen.findByRole('menuitem', { name: /Fire everyone in the lounge/ });
    const danger = item.getAttribute('data-variant');
    const count = item.textContent;
    await user.click(item);

    // Assert
    expect({
      before,
      danger,
      count,
      dialog: (await screen.findByRole('dialog', { name: 'Fire the person in the lounge?' }))
        .isConnected,
    }).toEqual({
      before: null,
      danger: 'destructive',
      count: 'Fire everyone in the lounge1',
      dialog: true,
    });
  });

  it('offers no lounge firing when everyone has work', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, {
      ...route,
      snapshot: aSnapshot({ tasks: [aTask()] }),
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'orders-api' }));
    await screen.findByRole('menu');

    // Assert
    expect(
      screen.queryByRole('menuitem', { name: /Fire everyone in the lounge/ }),
    ).not.toBeInTheDocument();
  });

  it('leaves New task and the settings to the top bar', () => {
    // Act
    renderWithOffice(<FloorPage />, { ...route, snapshot });

    // Assert
    expect([
      screen.queryByRole('button', { name: 'New task' }),
      screen.queryByRole('button', { name: 'Settings' }),
    ]).toEqual([null, null]);
  });

  describe('look', () => {
    it('offers only the office and the board', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });
      const looks = screen.getByRole('radiogroup', { name: 'Floor look' });
      const english = within(looks)
        .getAllByRole('radio')
        .map((look) => look.textContent);
      act(() => {
        void i18n.changeLanguage('pt-PT');
      });
      const portuguese = within(looks)
        .getAllByRole('radio')
        .map((look) => look.textContent);

      // Assert
      expect({ english, portuguese }).toEqual({
        english: ['Office', 'Board'],
        portuguese: ['Escritório', 'Quadro'],
      });
    });

    it.each(['future', 'nonsense'])('opens on the office when the look kept is %s', (kept) => {
      // Arrange
      localStorage.setItem(LOOK_KEY, kept);

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      expect({
        scene: screen.queryByRole('group', { name: 'The office on orders-api' }) !== null,
        chosen: screen.getByRole('radio', { checked: true }).textContent,
      }).toEqual({ scene: true, chosen: 'Office' });
    });

    it.each([
      ['office', true],
      ['board', false],
    ])(
      'shows the queue and the visitors on the %s look, with the floor wall only on the office',
      (look, wall) => {
        // Arrange
        localStorage.setItem(LOOK_KEY, look);
        const queued = {
          ...snapshot,
          tasks: [...snapshot.tasks, aTask({ id: 'task-queued', status: 'queued' })],
        };

        // Act
        const { client } = renderWithOffice(<FloorPage />, { ...route, snapshot: queued });

        // Assert
        expect({
          tray: screen.queryByRole('complementary', { name: 'Queued' }) !== null,
          visitors: client.commands.some((command) => command.name === 'visitors.look'),
          wall: screen.queryByRole('region', { name: 'The wall' }) !== null,
        }).toEqual({ tray: true, visitors: true, wall });
      },
    );

    it.each([
      ['office', true, false],
      ['board', false, true],
    ])(
      'floats the queue over the %s look, or lays it out in the page above the board’s clock',
      (look, floats, aboveClock) => {
        // Arrange
        localStorage.setItem(LOOK_KEY, look);
        const queued = {
          ...snapshot,
          tasks: [...snapshot.tasks, aTask({ id: 'task-queued', status: 'queued' })],
        };

        // Act
        renderWithOffice(<FloorPage />, { ...route, snapshot: queued });
        const tray = screen.getByRole('complementary', { name: 'Queued' });
        const board = screen.queryAllByRole('button', { name: 'Open the whiteboard' });

        // Assert
        expect({
          floats: tray.classList.contains('absolute'),
          aboveClock:
            !floats && board.some((button) => tray.nextElementSibling?.contains(button) === true),
        }).toEqual({ floats, aboveClock });
      },
    );

    it('opens on the look the reader chose last time', () => {
      // Arrange
      localStorage.setItem(LOOK_KEY, 'board');

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      expect(screen.getByRole('region', { name: 'Engineering' })).toBeInTheDocument();
    });

    it('switches to the board and remembers it', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      await user.click(screen.getByRole('radio', { name: 'Board' }));

      // Assert
      expect({
        board: screen.queryByRole('region', { name: 'Engineering' }) !== null,
        scene: screen.queryByRole('group', { name: 'The office on orders-api' }),
        stored: localStorage.getItem(LOOK_KEY),
      }).toEqual({ board: true, scene: null, stored: 'board' });
    });

    it('keeps the look when the chosen one is pressed again', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      await user.click(screen.getByRole('radio', { name: 'Office' }));

      // Assert
      expect({
        scene: screen.queryByRole('group', { name: 'The office on orders-api' }) !== null,
        stored: localStorage.getItem(LOOK_KEY),
      }).toEqual({ scene: true, stored: null });
    });
  });

  it('sums up who waits for you, what is queued and who has no work as chips, as the floor list does', () => {
    // Act
    renderWithOffice(<FloorPage />, {
      ...route,
      snapshot: {
        ...snapshot,
        tasks: [...snapshot.tasks, aTask({ id: 'task-queued', status: 'queued' })],
      },
    });

    // Assert
    const counts = screen.getByRole('list', { name: 'On this floor' });
    expect(
      within(counts)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['1 needs you', '1 queued', '1 without work']);
  });

  it('hides each chip when its count is nought', () => {
    // Arrange
    const onlyWaiting = {
      ...snapshot,
      staff: [aPerson()],
      tasks: [aTask({ status: 'waiting' })],
    };
    const quiet = { ...snapshot, staff: [], tasks: [] };

    // Act
    const { unmount } = renderWithOffice(<FloorPage />, { ...route, snapshot: onlyWaiting });
    const waiting = screen.getByRole('list', { name: 'On this floor' }).textContent;
    unmount();
    renderWithOffice(<FloorPage />, { ...route, snapshot: quiet });

    // Assert
    expect([waiting, screen.queryByRole('list', { name: 'On this floor' })]).toEqual([
      '1 needs you',
      null,
    ]);
  });

  it('opens the firing of the lounge from the chip of who has no work, and fires them once confirmed', async () => {
    // Arrange
    const crowded = {
      ...snapshot,
      staff: [...snapshot.staff, aPerson({ id: 'staff-9', name: 'Ida' })],
    };
    const { user, client } = renderWithOffice(<FloorPage />, { ...route, snapshot: crowded });
    const chip = screen.getByRole('button', { name: 'Fire the people without work' });

    // Act
    await user.click(chip);
    const dialog = await screen.findByRole('dialog', { name: 'Fire the 2 people in the lounge?' });
    await user.click(within(dialog).getByRole('button', { name: 'Fire 2 people' }));

    // Assert
    expect({
      text: chip.textContent,
      title: chip.title,
      fired: client.commands.filter((command) => command.name === 'staff.fireLounge'),
    }).toEqual({
      text: '2 without work',
      title: 'Fire the people without work',
      fired: [
        {
          name: 'staff.fireLounge',
          input: { floorId: 'floor-1', staffIds: ['staff-4', 'staff-9'] },
        },
      ],
    });
  });

  it('fires nobody when the firing opened from the chip of who has no work is cancelled', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<FloorPage />, { ...route, snapshot });
    await user.click(screen.getByRole('button', { name: 'Fire the people without work' }));
    const dialog = await screen.findByRole('dialog', { name: 'Fire the person in the lounge?' });

    // Act
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    // Assert
    expect({
      dialog: screen.queryByRole('dialog'),
      fired: client.commands.filter((command) => command.name === 'staff.fireLounge'),
    }).toEqual({ dialog: null, fired: [] });
  });

  it.each([
    ['Enter', '{Enter}'],
    ['Space', ' '],
  ])(
    'opens the firing of the lounge from the chip of who has no work with %s',
    async (_key, keys) => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      screen.getByRole('button', { name: 'Fire the people without work' }).focus();

      // Act
      await user.keyboard(keys);

      // Assert
      expect(
        (await screen.findByRole('dialog', { name: 'Fire the person in the lounge?' })).isConnected,
      ).toBe(true);
    },
  );

  it('offers the firing from the chip of who has no work on the board look', async () => {
    // Arrange
    localStorage.setItem(LOOK_KEY, 'board');
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

    // Act
    await user.click(screen.getByRole('button', { name: 'Fire the people without work' }));

    // Assert
    expect(
      (await screen.findByRole('dialog', { name: 'Fire the person in the lounge?' })).isConnected,
    ).toBe(true);
  });

  it('names the chip of who has no work in Portuguese', () => {
    // Arrange
    renderWithOffice(<FloorPage />, { ...route, snapshot });

    // Act
    act(() => {
      void i18n.changeLanguage('pt-PT');
    });

    // Assert
    const chip = screen.getByRole('button', { name: 'Despedir quem está sem trabalho' });
    expect({ text: chip.textContent, title: chip.title }).toEqual({
      text: '1 sem trabalho',
      title: 'Despedir quem está sem trabalho',
    });
  });

  it('keeps the chip of who waits for you as plain text, and offers no firing when nobody is without work', () => {
    // Arrange
    const onlyWaiting = { ...snapshot, staff: [aPerson()], tasks: [aTask({ status: 'waiting' })] };

    // Act
    renderWithOffice(<FloorPage />, { ...route, snapshot: onlyWaiting });

    // Assert
    const counts = screen.getByRole('list', { name: 'On this floor' });
    expect({
      buttons: within(counts).queryAllByRole('button'),
      fire: screen.queryByRole('button', { name: 'Fire the people without work' }),
    }).toEqual({ buttons: [], fire: null });
  });

  it('shows only the chip of who has no work when nobody waits for you', () => {
    // Arrange
    const onlyIdle = { ...snapshot, staff: [aPerson()], tasks: [] };

    // Act
    renderWithOffice(<FloorPage />, { ...route, snapshot: onlyIdle });

    // Assert
    expect(screen.getByRole('list', { name: 'On this floor' }).textContent).toBe('1 without work');
  });

  describe('zoom', () => {
    it('zooms in up to four times the size', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      const zoomIn = screen.getByRole('button', { name: 'Zoom in' });

      // Act
      for (let step = 0; step < 7; step += 1) await user.click(zoomIn);

      // Assert
      expect({
        shown: screen.getByText('400%').textContent,
        disabled: zoomIn.hasAttribute('disabled'),
        width: screen.getByRole('group', { name: 'The office on orders-api' }).style.width,
      }).toEqual({ shown: '400%', disabled: true, width: '400%' });
    });

    it('zooms out down to half the size', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      const zoomOut = screen.getByRole('button', { name: 'Zoom out' });

      // Act
      for (let step = 0; step < 4; step += 1) await user.click(zoomOut);

      // Assert
      expect([screen.getByText('50%').textContent, zoomOut.hasAttribute('disabled')]).toEqual([
        '50%',
        true,
      ]);
    });

    describe('below 640 px', () => {
      /** A screen of this width, which can turn to another while the page is open. */
      function screenOf(width: number) {
        const listeners = new Set<() => void>();
        const state = { width };
        vi.stubGlobal('matchMedia', (query: string) => ({
          get matches() {
            return query === '(max-width: 639.98px)' && state.width < 640;
          },
          addEventListener: (_: string, listener: () => void) => listeners.add(listener),
          removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
        }));
        return {
          turn: (to: number) => {
            state.width = to;
            for (const listener of listeners) listener();
          },
        };
      }

      afterEach(() => vi.unstubAllGlobals());

      it('stops zooming out at 80%, with the button, a pinch or ctrl and the wheel, and turns the button off there', async () => {
        // Arrange
        screenOf(390);
        const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
        const zoomOut = screen.getByRole('button', { name: 'Zoom out' });
        const view = screen.getByRole('region', { name: 'Office view' });

        // Act
        for (let step = 0; step < 3; step += 1) await user.click(zoomOut);
        const pressed = {
          shown: screen.getByText('80%').textContent,
          off: zoomOut.hasAttribute('disabled'),
        };
        fireEvent.wheel(view, { deltaY: 800, ctrlKey: true });
        fireEvent.pointerDown(view, { pointerId: 1, clientX: 100, clientY: 100 });
        fireEvent.pointerDown(view, { pointerId: 2, clientX: 300, clientY: 100 });
        fireEvent.pointerMove(view, { pointerId: 2, clientX: 150, clientY: 100 });

        // Assert
        expect({ pressed, after: screen.getByText('80%').textContent }).toEqual({
          pressed: { shown: '80%', off: true },
          after: '80%',
        });
      });

      it('brings a scene zoomed out further up to 80% when the screen turns narrow, and leaves wider screens as they were', async () => {
        // Arrange
        const phone = screenOf(1280);
        const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
        const zoomOut = screen.getByRole('button', { name: 'Zoom out' });
        for (let step = 0; step < 4; step += 1) await user.click(zoomOut);
        const wide = screen.getByText('50%').textContent;

        // Act
        act(() => phone.turn(390));

        // Assert
        expect({ wide, narrow: screen.getByText('80%').textContent }).toEqual({
          wide: '50%',
          narrow: '80%',
        });
      });
    });

    it('resets the zoom', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      await user.click(screen.getByRole('button', { name: 'Zoom in' }));

      // Act
      await user.click(screen.getByRole('button', { name: 'Reset zoom' }));

      // Assert
      expect([
        screen.getByText('100%').textContent,
        screen.getByRole('button', { name: 'Reset zoom' }).hasAttribute('disabled'),
      ]).toEqual(['100%', true]);
    });
  });

  describe('moving around the scene', () => {
    const view = () => screen.getByRole('region', { name: 'Office view' });

    it('shows no tooltip over the scene, and tells a screen reader how to move around', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      expect({
        tooltip: view().getAttribute('title'),
        description: view().getAttribute('aria-description'),
      }).toEqual({
        tooltip: null,
        description:
          'Drag to move around, scroll or pinch to zoom. With the view selected: arrow keys move, + and − zoom, 0 resets.',
      });
    });

    it('zooms around the pointer with the wheel, as far as four times the size', async () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      const taken = !fireEvent.wheel(view(), { deltaY: -800, clientX: 100, clientY: 50 });
      await act(() => new Promise(requestAnimationFrame));
      const first = {
        shown: screen.getByText('272%').textContent,
        left: view().scrollLeft,
        top: view().scrollTop,
      };
      fireEvent.wheel(view(), { deltaY: -800 });
      fireEvent.wheel(view(), { deltaY: -800 });
      await act(() => new Promise(requestAnimationFrame));

      // Assert
      expect({ taken, first, last: screen.getByText('400%').textContent }).toEqual({
        taken: true,
        first: { shown: '272%', left: 172, top: 86 },
        last: '400%',
      });
    });

    it('moves the scene when dragged, and the click that ends the drag opens nobody', async () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot });
      const grace = screen.getByRole('button', { name: 'Grace, Needs you, a question' });
      view().scrollLeft = 100;
      view().scrollTop = 100;

      // Act
      fireEvent.pointerDown(grace, {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: 50,
        clientY: 50,
      });
      fireEvent.pointerMove(grace, { pointerId: 1, clientX: 52, clientY: 51 });
      const still = [view().scrollLeft, view().scrollTop];
      fireEvent.pointerMove(grace, { pointerId: 1, clientX: 30, clientY: 20 });
      fireEvent.pointerUp(grace, { pointerId: 1 });
      fireEvent.click(grace);
      await act(() => Promise.resolve());

      // Assert
      expect({
        still,
        moved: [view().scrollLeft, view().scrollTop],
        card: screen.queryByRole('article', { name: 'Grace' }),
      }).toEqual({ still: [100, 100], moved: [120, 130], card: null });
    });

    it('opens a person after a press that did not move', async () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot });
      const grace = screen.getByRole('button', { name: 'Grace, Needs you, a question' });

      // Act
      fireEvent.pointerDown(grace, {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: 50,
        clientY: 50,
      });
      fireEvent.pointerUp(grace, { pointerId: 1 });
      fireEvent.click(grace);

      // Assert
      expect(followed(snapshot)).toBe('Grace');
    });

    it('leaves the scene where it is for other mouse buttons and pointers it never saw pressed', () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      fireEvent.pointerDown(view(), {
        pointerId: 1,
        pointerType: 'mouse',
        button: 2,
        clientX: 50,
        clientY: 50,
      });
      fireEvent.pointerMove(view(), { pointerId: 1, clientX: 0, clientY: 0 });
      fireEvent.pointerMove(view(), { pointerId: 7, clientX: 0, clientY: 0 });

      // Assert
      expect([view().scrollLeft, view().scrollTop]).toEqual([0, 0]);
    });

    it('zooms with a pinch (a third finger changes nothing), and a finger left on the glass afterwards moves nothing', async () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      fireEvent.pointerDown(view(), { pointerId: 1, pointerType: 'touch', clientX: 0, clientY: 0 });
      fireEvent.pointerDown(view(), {
        pointerId: 2,
        pointerType: 'touch',
        clientX: 100,
        clientY: 0,
      });
      fireEvent.pointerDown(view(), {
        pointerId: 3,
        pointerType: 'touch',
        clientX: 50,
        clientY: 90,
      });
      fireEvent.pointerUp(view(), { pointerId: 3 });
      fireEvent.pointerMove(view(), { pointerId: 2, clientX: 200, clientY: 0 });
      fireEvent.pointerUp(view(), { pointerId: 2 });
      fireEvent.pointerMove(view(), { pointerId: 1, clientX: 80, clientY: 80 });
      await act(() => new Promise(requestAnimationFrame));

      // Assert
      expect({ shown: screen.getByText('200%').textContent, top: view().scrollTop }).toEqual({
        shown: '200%',
        top: 0,
      });
    });

    it('moves with the arrow keys, zooms with + and −, and resets with 0', () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot });
      const press = (key: string) => !fireEvent.keyDown(view(), { key });

      // Act
      const seen = {
        moved: [press('ArrowRight'), press('ArrowDown'), view().scrollLeft, view().scrollTop],
        back: [press('ArrowLeft'), press('ArrowUp'), view().scrollLeft, view().scrollTop],
        zoomed: [press('+'), press('='), screen.getByText('156%').textContent],
        out: [press('-'), screen.getByText('125%').textContent],
        reset: [press('0'), screen.getByText('100%').textContent],
        other: press('x'),
      };

      // Assert
      expect(seen).toEqual({
        moved: [true, true, 48, 48],
        back: [true, true, 0, 0],
        zoomed: [true, true, '156%'],
        out: [true, '125%'],
        reset: [true, '100%'],
        other: false,
      });
    });

    it('leaves keys pressed on a desk to the desk', () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      fireEvent.keyDown(screen.getByRole('button', { name: 'Ada, Working' }), {
        key: '+',
      });

      // Assert
      expect(screen.getByText('100%').textContent).toBe('100%');
    });
  });

  describe('office scene', () => {
    it('seats everyone at work at a desk with how they are doing, and whoever has none in the lounge', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      const scene = screen.getByRole('group', { name: 'The office on orders-api' });
      const WALL = ['Wall clock', 'Open the whiteboard'];
      const names = (within: HTMLElement) =>
        Array.from(within.querySelectorAll('[role="button"]'))
          .map((button) => button.getAttribute('aria-label'))
          .filter((label) => !WALL.includes(label ?? ''));
      expect({
        scene: names(scene),
        lounge: names(screen.getByRole('group', { name: 'Lounge' })),
      }).toEqual({
        scene: [
          'Ada, Working',
          'Grace, Needs you, a question',
          'Linus, Failed',
          'Hire',
          'Hire',
          'Barbara, No task',
        ],
        lounge: ['Barbara, No task'],
      });
    });

    it('rings a person in the focus colour, edged in the page colour, on keyboard focus only', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      const scene = screen.getByRole('group', { name: 'The office on orders-api' });
      const ada = within(scene).getByRole('button', { name: 'Ada, Working' });
      const ring = ada.querySelector(':scope > .focus-ring');
      expect({
        shows: ada
          .getAttribute('class')
          ?.split(' ')
          .filter((name) => name.includes('.focus-ring')),
        ring: [ring?.getAttribute('class'), ring?.getAttribute('fill')],
        strokes: Array.from(ring?.querySelectorAll('circle') ?? []).map((circle) => [
          circle.getAttribute('stroke'),
          circle.getAttribute('stroke-width'),
        ]),
      }).toEqual({
        shows: ['[&:focus-visible_.focus-ring]:opacity-100'],
        ring: ['focus-ring opacity-0', 'none'],
        strokes: [
          ['var(--background)', '6'],
          ['var(--ring)', '3'],
        ],
      });
    });

    it('seats the floor’s lead at the head desk, crowned', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: led });

      // Assert
      const scene = screen.getByRole('group', { name: 'The office on orders-api' });
      const lead = within(scene).getByRole('button', {
        name: 'Grace, Floor director, Needs you, a question',
      });
      const WALL = ['Wall clock', 'Open the whiteboard'];
      const firstPerson = within(scene)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
        .find((label) => !WALL.includes(label ?? ''));
      expect({
        first: firstPerson,
        crown: lead.querySelectorAll('path[fill="var(--primary)"]').length,
      }).toEqual({ first: 'Grace, Floor director, Needs you, a question', crown: 1 });
    });

    it('draws what people do: a sign by each, a light over a desk waiting for you, and huddles', () => {
      // Arrange
      const living = {
        ...snapshot,
        tasks: [
          aTask({ status: 'working', doing: 'typing' }),
          aTask({ id: 'task-2', staffId: 'staff-2', title: 'Answer me', status: 'waiting' }),
          aTask({
            id: 'sub',
            staffId: 'staff-3',
            parentTaskId: 'task-1',
            status: 'working',
            doing: 'browsing',
          }),
        ],
      };

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: living });

      // Assert
      const scene = screen.getByRole('group', { name: 'The office on orders-api' });
      expect({
        ada: within(scene).getByRole('button', { name: 'Ada, Working' }).isConnected,
        signs: Array.from(scene.querySelectorAll('[data-sign-kind]')).map((sign) =>
          sign.getAttribute('data-sign-kind'),
        ),
        lights: scene.querySelectorAll('[data-light]').length,
        huddles: scene.querySelectorAll('[data-huddle]').length,
        wall: screen.getByRole('region', { name: 'The wall' }).isConnected,
      }).toEqual({
        ada: true,
        signs: ['typing', 'needsYou', 'browsing', 'noTask'],
        lights: 1,
        huddles: 2,
        wall: true,
      });
    });

    it('keeps the door and the wall inside the floor’s height, so a tall wall cannot push its header off the top', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      const corner = screen.getByRole('region', { name: 'The wall' }).parentElement;
      const column = corner?.parentElement;
      expect({
        narrow: ['max-h-[calc(100%-2rem)]', 'min-h-0'].map((name) =>
          column?.classList.contains(name),
        ),
        wide: corner?.classList.contains('lg:max-h-[calc(100%-2rem)]'),
      }).toEqual({ narrow: [true, true], wide: true });
    });

    it('puts the zoom bar above the door and the wall below the wide layout, so neither covers it', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      const corner = screen.getByRole('region', { name: 'The wall' }).parentElement;
      const column = corner?.parentElement;
      const bar = screen.getByRole('button', { name: 'Zoom in' }).parentElement;
      // The bar and the door-and-wall stack share one column, the bar first.
      expect(bar?.parentElement).toBe(column);
      expect(column?.firstElementChild).toBe(bar);
      // Below the wide layout the column sits along the bottom, stacked and right-aligned, letting clicks through.
      expect(column).toHaveClass(
        'absolute',
        'inset-x-4',
        'bottom-4',
        'flex-col',
        'items-end',
        'pointer-events-none',
      );
      // From the wide layout on, the column steps aside and its children place themselves.
      expect(column).toHaveClass('lg:contents');
      // The bar takes clicks and goes back to the bottom-right corner on the wide layout.
      expect(bar).toHaveClass('pointer-events-auto', 'lg:absolute', 'lg:right-4', 'lg:bottom-4');
      // The stack takes clicks and keeps to the left of the column.
      expect(corner).toHaveClass('pointer-events-auto', 'self-start');
      // On the wide layout the stack goes back to the bottom-left corner.
      expect(corner).toHaveClass('lg:absolute', 'lg:bottom-4', 'lg:left-4', 'lg:z-10');
    });

    it('lets Tab reach the zoom bar before the open whiteboard', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      const scene = screen.getByRole('group', { name: 'The office on orders-api' });
      await user.click(within(scene).getByRole('button', { name: 'Open the whiteboard' }));

      // Act
      const zoom = screen.getByRole('button', { name: 'Zoom in' });
      const close = screen.getByRole('button', { name: 'Close the whiteboard' });

      // Assert
      expect(zoom.compareDocumentPosition(close) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    describe('bottom column', () => {
      const visiting = {
        ...snapshot,
        visitors: [
          { sessionId: 'outside-1', floorId: 'floor-1', harnessId: 'claude-code', canMoveIn: true },
        ],
      };
      const parts = () => {
        const corner = screen.getByRole('region', { name: 'The wall' }).parentElement;
        const column = corner?.parentElement;
        const bar = screen.getByRole('button', { name: 'Zoom in' }).parentElement;
        return { corner, column, bar };
      };
      const labels = (root: Element | null | undefined) =>
        Array.from(root?.querySelectorAll('button') ?? []).map(
          (button) => button.getAttribute('aria-label') ?? button.textContent?.trim(),
        );

      it('lists the zoom bar before the visitors and the wall in the DOM, so Tab reaches it first', () => {
        // Act
        renderWithOffice(<FloorPage />, { ...route, snapshot: visiting });

        // Assert
        const { column } = parts();
        const order = labels(column);
        expect({
          children: Array.from(column?.children ?? []).map(
            (child) => child.querySelectorAll('button').length > 0,
          ),
          zoom: order.slice(0, 3),
          door: order.indexOf('Visitors1'),
          wall: order.indexOf('Add an app to the wall') > order.indexOf('Visitors1'),
        }).toEqual({
          children: [true, true],
          zoom: ['Zoom in', 'Zoom out', 'Reset zoom'],
          door: 3,
          wall: true,
        });
      });

      it.each([
        ['visitors and an open wall', visiting, undefined],
        ['visitors and a header-only wall', visiting, 'closed'],
        ['no visitors and an open wall', snapshot, undefined],
        ['no visitors and a header-only wall', snapshot, 'closed'],
      ])(
        'lets clicks through the column but not through the bar or the stack, with %s',
        (_name, data, wall) => {
          // Arrange
          if (wall) localStorage.setItem('cubo.floorWall', wall);

          // Act
          renderWithOffice(<FloorPage />, { ...route, snapshot: data });

          // Assert
          const { corner, column, bar } = parts();
          expect({
            column: column?.classList.contains('pointer-events-none'),
            bar: [
              bar?.classList.contains('pointer-events-auto'),
              bar?.classList.contains('pointer-events-none'),
            ],
            stack: [
              corner?.classList.contains('pointer-events-auto'),
              corner?.classList.contains('pointer-events-none'),
            ],
            wall: screen.getByRole('region', { name: 'The wall' }).isConnected,
            door: screen.queryByRole('button', { name: /^Visitors/ }) !== null,
          }).toEqual({
            column: true,
            bar: [true, false],
            stack: [true, false],
            wall: true,
            door: data === visiting,
          });
        },
      );

      it('keeps the zoom bar working with visitors at the door and the wall hidden', async () => {
        // Arrange
        localStorage.setItem('cubo.floorWall', 'closed');
        const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: visiting });

        // Act
        await user.click(screen.getByRole('button', { name: 'Zoom in' }));
        await user.click(screen.getByRole('button', { name: 'Zoom in' }));
        await user.click(screen.getByRole('button', { name: 'Zoom out' }));

        // Assert
        expect(screen.getByText('125%').isConnected).toBe(true);
      });

      it('shows the visitors alone in the column on the board, with no zoom bar and no wall, at the door’s old place', () => {
        // Arrange
        localStorage.setItem(LOOK_KEY, 'board');

        // Act
        renderWithOffice(<FloorPage />, { ...route, snapshot: visiting });

        // Assert
        const stack = screen.getByRole('button', { name: /^Visitors/ }).parentElement;
        const column = stack?.parentElement;
        expect({
          zoom: ['Zoom in', 'Zoom out', 'Reset zoom'].map((name) =>
            screen.queryByRole('button', { name }),
          ),
          wall: screen.queryByRole('region', { name: 'The wall' }),
          children: column?.children.length,
          column: column?.classList.contains('pointer-events-none'),
          stack: [
            'pointer-events-auto',
            'self-start',
            'lg:absolute',
            'lg:bottom-4',
            'lg:left-4',
            'lg:z-10',
          ].map((name) => stack?.classList.contains(name)),
        }).toEqual({
          zoom: [null, null, null],
          wall: null,
          children: 1,
          column: true,
          stack: [true, true, true, true, true, true],
        });
      });
    });

    it('marks everyone with their work sign, named, with a tooltip, in its state’s colour', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      const scene = screen.getByRole('group', { name: 'The office on orders-api' });
      const signs = Array.from(scene.querySelectorAll('[data-sign-kind]'));
      expect(
        signs.map((sign) => ({
          kind: sign.getAttribute('data-sign-kind'),
          name: sign.getAttribute('aria-label'),
          tooltip: sign.querySelector('title')?.textContent,
          ring: sign.querySelector('circle')?.getAttribute('stroke'),
        })),
      ).toEqual([
        {
          kind: 'working',
          name: 'Working',
          tooltip: 'Working',
          ring: 'var(--sign-work)',
        },
        {
          kind: 'needsYou',
          name: 'Needs you · a question',
          tooltip: 'Needs you · a question',
          ring: 'var(--sign-hand)',
        },
        { kind: 'failed', name: 'Failed', tooltip: 'Failed', ring: 'var(--sign-failed)' },
        { kind: 'noTask', name: 'No task', tooltip: 'No task', ring: 'var(--sign-free)' },
      ]);
    });

    it('fills the sign of finished work with its colour', () => {
      // Arrange
      const finished = {
        ...snapshot,
        tasks: [
          aTask({
            status: 'idle',
            review: { since: '2026-12-11T10:00:00.000Z', summary: 'Done', checks: [] },
          }),
        ],
      };

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: finished });

      // Assert
      const done = screen.getByRole('img', { name: 'Ready for review' });
      expect({
        fill: done.querySelector('circle')?.getAttribute('fill'),
        ink: done.getAttribute('color'),
      }).toEqual({
        fill: 'var(--sign-done)',
        ink: 'var(--card)',
      });
    });

    it('keeps every name card inside the scene, so a card by the left wall keeps its whole state line', async () => {
      // Arrange
      await act(() => i18n.changeLanguage('pt-PT'));
      const staff = ['Dennis Ritchie', 'Gwen', 'Liam', 'Bart', 'Kate', 'Ada'].map((name, index) =>
        aPerson({ id: `staff-${index + 1}`, name }),
      );
      const waiting = {
        ...snapshot,
        staff,
        tasks: staff.map((person, index) =>
          aTask({
            id: `task-${index + 1}`,
            staffId: person.id,
            title: 'Background named task',
            status: 'waiting',
            pendingPermission: {
              id: `p-${index}`,
              title: 'Run tests',
              options: [],
              requestedAt: '2026-12-11T10:00:00.000Z',
            },
          }),
        ),
      };

      // Act
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: waiting });

      // Assert
      const [minX = 0, , width = 0] = (
        container.querySelector('svg[role="group"]')?.getAttribute('viewBox') ?? ''
      )
        .split(' ')
        .map(Number);
      const outside = Array.from(container.querySelectorAll('[data-name-card] rect')).filter(
        (rect) => {
          const x = Number(rect.getAttribute('x'));
          return x < minX || x + Number(rect.getAttribute('width')) > minX + width;
        },
      );
      expect({
        cards: container.querySelectorAll('[data-name-card]').length,
        outside: outside.length,
      }).toEqual({
        cards: 6,
        outside: 0,
      });
      await act(() => i18n.changeLanguage('en'));
    });

    it('keeps name cards and bubbles clear of the signs beside people', () => {
      // Arrange
      const titles = ['Fix', 'Ship', 'Build', 'Review', 'Release'];
      const statuses = ['waiting', 'failed', 'idle', 'queued', 'working'] as const;
      const staff = ['Adam', 'Gwen', 'Liam', 'Bart', 'Kate'].map((name, index) =>
        aPerson({ id: `staff-${index + 1}`, name }),
      );
      const crowded = {
        ...snapshot,
        staff,
        tasks: staff.map((person, index) =>
          aTask({
            id: `task-${index + 1}`,
            staffId: person.id,
            title: titles[index],
            status: statuses[index],
          }),
        ),
      };

      // Act
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: crowded });

      // Assert
      type Box = { x: number; y: number; width: number; height: number };
      const num = (element: Element | null | undefined, name: string) =>
        Number(element?.getAttribute(name));
      const shifts = (element: Element) =>
        (element.getAttribute('transform') ?? '').match(/-?[\d.]+/g)?.map(Number) ?? [];
      const signs: Box[] = Array.from(container.querySelectorAll('[data-sign-kind] circle')).map(
        (circle) => ({
          x: num(circle, 'cx') - 10,
          y: num(circle, 'cy') - 10,
          width: 20,
          height: 20,
        }),
      );
      const plates: Box[] = Array.from(container.querySelectorAll('[data-name-card] rect')).map(
        (rect) => ({
          x: num(rect, 'x'),
          y: num(rect, 'y'),
          width: num(rect, 'width'),
          height: num(rect, 'height'),
        }),
      );
      const bubbles: Box[] = Array.from(container.querySelectorAll('[data-bubble]')).map(
        (bubble) => {
          const [ax = 0, ay = 0] = shifts(bubble);
          const rect = bubble.querySelector('rect');
          const shifted = rect?.parentElement;
          const [dx = 0, dy = 0] = shifted ? shifts(shifted) : [];
          return {
            x: ax + dx + num(rect, 'x'),
            y: ay + dy + num(rect, 'y'),
            width: num(rect, 'width'),
            height: num(rect, 'height'),
          };
        },
      );
      const overlaps = (a: Box, b: Box) =>
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
      expect({
        signs: signs.length,
        bubbles: bubbles.length,
        clashes: [...plates, ...bubbles].filter((box) => signs.some((sign) => overlaps(box, sign)))
          .length,
      }).toEqual({ signs: 5, bubbles: 4, clashes: 0 });
    });

    it('keeps people at their desks until their main task is finished; a helper shows in grey the name of the lead they report to', () => {
      // Arrange
      const helping = {
        ...snapshot,
        tasks: [
          aTask({ status: 'stopped', title: 'Ship the cart' }),
          aTask({
            id: 'sub',
            staffId: 'staff-3',
            parentTaskId: 'task-1',
            status: 'idle',
            title: 'Test the cart',
          }),
        ],
      };

      // Act
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: helping });

      // Assert
      const card = (name: string) =>
        container.querySelector(`[data-name-card="${name}"]`)?.textContent;
      expect({
        lounge: within(screen.getByRole('group', { name: 'Lounge' }))
          .getAllByRole('button')
          .map((button) => button.getAttribute('aria-label')),
        ada: card('Ada'),
        linus: card('Linus'),
        leaders: container.querySelectorAll('[data-card-leader]').length,
        handoffs: container.querySelectorAll('[data-handoff]').length,
      }).toEqual({
        lounge: ['Grace, No task', 'Barbara, No task'],
        ada: 'AdaStopped · Ship the cart',
        linus: 'LinusWorking · with Ada',
        leaders: 0,
        // Linus's part is still open, so the line from Ada's desk to his stays until it reports.
        handoffs: 1,
      });
    });

    it('moves name cards clear of each other, so two people side by side can both be read', () => {
      // Arrange
      const idle = ['Ada Lovelace', 'Grace Hopper'].map((name, index) =>
        aPerson({ id: `staff-${index + 1}`, name }),
      );

      // Act
      const { container } = renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: aSnapshot({ floors: snapshot.floors, staff: idle }),
      });

      // Assert
      const plates = Array.from(container.querySelectorAll('[data-name-card] rect')).map(
        (rect) => ({
          x: Number(rect.getAttribute('x')),
          y: Number(rect.getAttribute('y')),
          width: Number(rect.getAttribute('width')),
          height: Number(rect.getAttribute('height')),
        }),
      );
      const [a, b] = plates;
      expect({
        plates: plates.length,
        apart:
          a!.x + a!.width <= b!.x ||
          b!.x + b!.width <= a!.x ||
          a!.y + a!.height <= b!.y ||
          b!.y + b!.height <= a!.y,
      }).toEqual({ plates: 2, apart: true });
    });

    it('says under their name when someone without work leaves', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      const scene = screen.getByRole('group', { name: 'The office on orders-api' });
      expect(within(scene).getByText('leaves in 20 h')).toBeInTheDocument();
    });

    it('draws a bubble over whoever is at work, waiting for the user or failed, saying so', () => {
      // Act
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      expect(
        Array.from(container.querySelectorAll('[data-bubble]')).map((bubble) => [
          bubble.getAttribute('data-bubble'),
          bubble.textContent,
        ]),
      ).toEqual([
        ['work', 'thinking…'],
        ['hand', 'Needs you · a question'],
        ['failed', 'Failed'],
      ]);
    });

    it('shows on the name card how full the context of each person’s work is, tinted near the limits', () => {
      // Arrange
      const filling = {
        ...snapshot,
        tasks: [
          aTask({ usage: { used: 350_000, size: 1_000_000 }, status: 'working' }),
          aTask({
            id: 'task-2',
            staffId: 'staff-2',
            title: 'Answer me',
            status: 'working',
            usage: { used: 160_000, size: 1_000_000 },
          }),
          aTask({ id: 'task-3', staffId: 'staff-3', title: 'Broken', status: 'failed' }),
        ],
      };

      // Act
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: filling });

      // Assert
      const fill = (name: string) =>
        container.querySelector(`[data-name-card="${name}"] [data-fill-tone]`);
      expect({
        ada: container.querySelector('[data-name-card="Ada"] text')?.textContent,
        tones: [fill('Ada'), fill('Grace'), fill('Linus')].map((element) =>
          element?.getAttribute('data-fill-tone'),
        ),
      }).toEqual({ ada: 'Ada · 35%', tones: ['danger', 'warning', undefined] });
    });

    it('says in the bubble that a person’s context is being compacted, in English and Portuguese', () => {
      // Arrange
      const compacting = { ...snapshot, tasks: [aTask({ status: 'working', compacting: true })] };
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: compacting });
      const bubble = () => container.querySelector('[data-bubble]')?.textContent;

      // Act
      const english = bubble();
      act(() => {
        void i18n.changeLanguage('pt-PT');
      });
      const portuguese = bubble();

      // Assert
      expect([english, portuguese]).toEqual(['compacting…', 'a compactar…']);
    });

    it('draws a bubble for someone just hired, an approval, a wait for a colleague and finished work', () => {
      // Arrange
      const scene = aSnapshot({
        floors: snapshot.floors,
        staff: [
          aPerson({ autoHired: true, hiredAt: new Date().toISOString() }),
          aPerson({ id: 'staff-2', name: 'Grace' }),
          aPerson({ id: 'staff-3', name: 'Linus' }),
          aPerson({ id: 'staff-4', name: 'Barbara' }),
          aPerson({ id: 'staff-5', name: 'Edsger', departmentId: 'dep-2' }),
        ],
        tasks: [
          aTask(),
          aTask({
            id: 'task-2',
            staffId: 'staff-2',
            status: 'waiting',
            pendingPermission: {
              id: 'p-1',
              title: 'Run tests',
              options: [],
              requestedAt: new Date().toISOString(),
            },
          }),
          aTask({ id: 'task-3', staffId: 'staff-3', status: 'idle', parentTaskId: 'task-1' }),
          aTask({
            id: 'task-4',
            staffId: 'staff-4',
            status: 'idle',
            review: { since: '2026-12-11T10:00:00.000Z', summary: 'Done', checks: [] },
          }),
          aTask({
            id: 'task-5',
            staffId: 'staff-5',
            plan: [
              {
                content: 'Writing the tests for the VAT rounding rules',
                status: 'in_progress',
                priority: 'medium',
              },
            ],
          }),
        ],
      });

      // Act
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: scene });

      // Assert
      expect(
        Array.from(container.querySelectorAll('[data-bubble]')).map((bubble) => [
          bubble.getAttribute('data-bubble'),
          Array.from(bubble.querySelectorAll('tspan'), (line) => line.textContent).join(' '),
        ]),
      ).toEqual([
        ['new', 'just hired'],
        ['hand', 'Needs you · approve Run tests'],
        ['work', 'Working · with Ada'],
        ['done', 'Ready for review'],
        ['work', 'Writing the tests for the VAT rounding rules'],
      ]);
    });

    it('lets a bubble take two lines, so the state’s detail reads in full, in a box as tall as the bubble', () => {
      // Arrange
      const helped = {
        ...snapshot,
        staff: snapshot.staff.map((person) =>
          person.id === 'staff-2' ? { ...person, name: 'Grace Brewster Hopper' } : person,
        ),
        tasks: [
          aTask({ status: 'idle' }),
          aTask({ id: 'part-1', staffId: 'staff-2', parentTaskId: 'task-1', status: 'working' }),
          aTask({ id: 'part-2', staffId: 'staff-3', parentTaskId: 'task-1', status: 'working' }),
        ],
      };

      // Act
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: helped });
      const lead = Array.from(container.querySelectorAll('[data-bubble]')).find((bubble) =>
        bubble.textContent?.startsWith('Working'),
      );
      const rect = lead?.querySelector('rect');

      // Assert
      expect({
        lines: Array.from(lead?.querySelectorAll('tspan') ?? [], (line) => line.textContent),
        height: rect?.getAttribute('height'),
        top: rect?.getAttribute('y'),
      }).toEqual({
        lines: ['Working ·', 'with Grace Brewster Hopper +1'],
        height: '36',
        top: '-36',
      });
    });

    it('ends the “just hired” bubble ten minutes after the hire, though nothing else changes', () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(new Date('2026-12-12T12:00:00.000Z'));
      const scene = aSnapshot({
        floors: snapshot.floors,
        staff: [aPerson({ autoHired: true, hiredAt: '2026-12-12T11:51:00.000Z' })],
        tasks: [aTask()],
      });
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: scene });
      const bubbles = () =>
        Array.from(container.querySelectorAll('[data-bubble]')).map((bubble) => bubble.textContent);
      const first = bubbles();

      // Act
      act(() => vi.advanceTimersByTime(59_999));
      const justBefore = bubbles();
      act(() => vi.advanceTimersByTime(1));
      const after = bubbles();
      const timers = vi.getTimerCount();
      vi.useRealTimers();

      // Assert
      expect({ first, justBefore, after, timers }).toEqual({
        first: ['just hired'],
        justBefore: ['just hired'],
        after: ['thinking…'],
        timers: 0,
      });
    });

    it('runs no timer for the “just hired” bubble while nobody is newly hired', () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(new Date('2026-12-12T12:00:00.000Z'));
      const scene = aSnapshot({
        floors: snapshot.floors,
        staff: [
          aPerson({ autoHired: true, hiredAt: '2026-12-12T11:40:00.000Z' }),
          aPerson({ id: 'staff-2', name: 'Grace', hiredAt: '2026-12-12T11:59:00.000Z' }),
        ],
        tasks: [aTask(), aTask({ id: 'task-2', staffId: 'staff-2' })],
      });

      // Act
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: scene });
      const timers = vi.getTimerCount();
      vi.useRealTimers();

      // Assert
      expect({
        bubbles: Array.from(container.querySelectorAll('[data-bubble]')).map(
          (bubble) => bubble.textContent,
        ),
        timers,
      }).toEqual({ bubbles: ['thinking…', 'thinking…'], timers: 0 });
    });

    it('names the operation at work, counts down to a repeating task’s next round, and puts each task on its name card', () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      vi.setSystemTime(new Date('2026-12-12T12:00:00.000Z'));
      const scene = aSnapshot({
        floors: snapshot.floors,
        staff: [
          aPerson(),
          aPerson({ id: 'staff-2', name: 'Grace' }),
          aPerson({ id: 'staff-3', name: 'Linus' }),
        ],
        tasks: [
          aTask({
            title: 'Fix the VAT rounding in the cart total',
            doing: 'typing',
            operation: 'Edit `src/cart.ts`',
          }),
          aTask({
            id: 'task-3',
            staffId: 'staff-3',
            title: 'Test it',
            status: 'queued',
            parentTaskId: 'task-1',
          }),
          aTask({
            id: 'task-2',
            staffId: 'staff-2',
            title: 'Watch issues',
            status: 'idle',
            repeat: {
              instruction: 'Check',
              everySeconds: 60,
              paused: false,
              runs: 1,
              nextRunAt: '2026-12-12T12:01:35.000Z',
            },
          }),
        ],
      });
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: scene });
      const bubbles = () =>
        Array.from(container.querySelectorAll('[data-bubble]')).map((bubble) => bubble.textContent);
      const first = bubbles();

      // Act
      act(() => vi.advanceTimersByTime(5000));
      const later = bubbles();
      vi.useRealTimers();

      // Assert
      expect({
        first,
        later,
        cards: Array.from(container.querySelectorAll('[data-card]')).map((card) => [
          card.getAttribute('data-card'),
          card.textContent,
        ]),
        helper: container.querySelector('[data-name-card="Linus"]')?.textContent,
      }).toEqual({
        first: ['Edit src/cart.ts', 'next round in 1:35'],
        later: ['Edit src/cart.ts', 'next round in 1:30'],
        cards: [
          ['working', 'Working · Fix the VAT rounding in the c…'],
          ['working', 'Working · Watch issues'],
          ['queued', 'Queued · Ada'],
        ],
        helper: 'LinusQueued · Ada',
      });
    });

    it('counts down in hours and minutes to a round more than an hour away', () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      vi.setSystemTime(new Date('2026-12-12T12:00:00.000Z'));
      const scene = aSnapshot({
        floors: snapshot.floors,
        tasks: [
          aTask({
            status: 'idle',
            repeat: {
              instruction: 'Check',
              everySeconds: 7200,
              paused: false,
              runs: 1,
              nextRunAt: '2026-12-12T14:05:00.000Z',
            },
          }),
        ],
      });

      // Act
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: scene });
      vi.useRealTimers();

      // Assert
      expect(container.querySelector('[data-bubble]')?.textContent).toBe('next round in 2 h 05');
    });

    it('keeps a countdown’s pill the size of the box it was placed by while its label ticks shorter', () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      vi.setSystemTime(new Date('2026-12-12T12:00:00.000Z'));
      const scene = aSnapshot({
        floors: snapshot.floors,
        tasks: [
          aTask({
            status: 'idle',
            repeat: {
              instruction: 'Check',
              everySeconds: 600,
              paused: false,
              runs: 1,
              nextRunAt: '2026-12-12T12:10:00.000Z',
            },
          }),
        ],
      });
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: scene });
      const pill = () => {
        const bubble = container.querySelector('[data-bubble]');
        return [bubble?.textContent, bubble?.querySelector('rect')?.getAttribute('width')];
      };
      const first = pill();

      // Act
      act(() => vi.advanceTimersByTime(1000));
      const later = pill();
      vi.useRealTimers();

      // Assert
      expect({ first, later }).toEqual({
        first: ['next round in 10:00', first[1]],
        later: ['next round in 9:59', first[1]],
      });
    });

    it('lets the lounge play: two at the paddle table, facing each other', () => {
      // Arrange
      const idle = ['Ada', 'Grace', 'Linus', 'Barbara'].map((name, index) =>
        aPerson({ id: `staff-${index + 1}`, name }),
      );

      // Act
      renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: aSnapshot({ floors: snapshot.floors, staff: idle }),
      });

      // Assert
      const lounge = screen.getByRole('group', { name: 'Lounge' });
      expect({
        swaying: lounge.querySelectorAll('.lounge-sway').length,
        facing: Array.from(lounge.querySelectorAll('g[transform]')).filter((g) =>
          g.getAttribute('transform')?.includes('scale(-1 1)'),
        ).length,
      }).toEqual({ swaying: 2, facing: 1 });
    });

    it('stands planters between zones side by side, and gives a lounge on a row of its own a coffee bar', () => {
      // Arrange
      const [floor] = snapshot.floors;
      const wide = aSnapshot({
        floors: [
          {
            ...floor!,
            departments: [...floor!.departments, { id: 'dep-3', name: 'Design', color: 'sky' }],
          },
        ],
        staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Grace' })],
        tasks: [aTask(), aTask({ id: 'task-2', staffId: 'staff-2' })],
      });

      // Act
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: wide });

      // Assert
      expect({
        planters: container.querySelectorAll('[data-planter]').length,
        coffeeBar: container.querySelectorAll('[data-coffee-bar]').length,
        windows: container.querySelectorAll('[data-window]').length > 0,
      }).toEqual({ planters: 2, coffeeBar: 1, windows: true });
    });

    it('shortens long department names painted on their zone', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      expect([
        screen.getByText('Engineering').textContent,
        screen.getByText(/^Quality/).textContent,
      ]).toEqual(['Engineering', 'Quality and assurance…']);
    });

    it('follows a person in their tab of the side pane, and the floor stays as it was', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      await user.click(screen.getByRole('button', { name: 'Grace, Needs you, a question' }));

      // Assert
      expect({
        followed: followed(snapshot),
        url: locationSpy.current,
        card: screen.queryByRole('article'),
      }).toEqual({
        followed: 'Grace',
        url: '/floors/floor-1',
        card: null,
      });
    });

    it.each(['Enter', ' '])('follows a person with the %j key', (key) => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      fireEvent.keyDown(screen.getByRole('button', { name: 'Ada, Working' }), { key });

      // Assert
      expect(followed(snapshot)).toBe('Ada');
    });

    it('shows who someone is after the pointer rests on them a second, and follows them from there', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      await user.hover(screen.getByRole('button', { name: 'Ada, Working' }));
      const card = await screen.findByText(
        'Software Engineer · Engineering',
        {},
        { timeout: 2000 },
      );

      // Act
      await user.click(screen.getByRole('button', { name: 'Open in the side pane' }));

      // Assert
      expect({ card: card instanceof HTMLElement, followed: followed(snapshot) }).toEqual({
        card: true,
        followed: 'Ada',
      });
    });

    it('ignores other keys on a desk', () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      fireEvent.keyDown(screen.getByRole('button', { name: 'Ada, Working' }), {
        key: 'a',
      });

      // Assert
      expect(locationSpy.current).toBe('/floors/floor-1');
    });

    it('hires into a department from its free desk', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: aSnapshot() });

      // Act
      await user.click(screen.getByRole('button', { name: 'Hire' }));

      // Assert
      expect(
        await screen.findByRole('dialog', { name: 'Hire into Engineering' }),
      ).toBeInTheDocument();
    });

    it('lets a click on the desk drawn over a free desk reach its Hire control', () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot: aSnapshot() });
      const hire = screen.getByRole('button', { name: 'Hire' });
      const desk = hire.closest('[data-desk]');

      // Act
      const drawn = Array.from(desk?.querySelectorAll('[data-desk-top]') ?? []);

      // Assert
      expect(drawn.map((top) => top.classList.contains('pointer-events-none'))).toEqual([true]);
    });

    it('catches a click anywhere from the top of a free desk’s Hire sign to the foot of its label', () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot: aSnapshot() });
      const hire = screen.getByRole('button', { name: 'Hire' });
      const sign = hire.querySelector('circle');
      const label = hire.querySelector('text');

      // Act
      const area = hire.querySelector('rect[data-hit-area]');

      // Assert
      const at = (element: Element | null, name: string) => Number(element?.getAttribute(name));
      const signTop = at(sign, 'cy') - at(sign, 'r');
      expect({
        fill: area?.getAttribute('fill'),
        coversTheSign: at(area, 'y') <= signTop && at(area, 'x') <= at(sign, 'cx') - at(sign, 'r'),
        coversTheLabel:
          at(area, 'y') + at(area, 'height') >= at(label, 'y') && at(area, 'x') <= at(label, 'x'),
        reachesRight:
          at(area, 'x') + at(area, 'width') >=
          Math.max(at(sign, 'cx') + at(sign, 'r'), at(label, 'x')),
      }).toEqual({
        fill: 'transparent',
        coversTheSign: true,
        coversTheLabel: true,
        reachesRight: true,
      });
    });

    it('hires from a free desk with the keyboard', async () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot: aSnapshot() });

      // Act
      fireEvent.keyDown(screen.getByRole('button', { name: 'Hire' }), { key: 'Enter' });

      // Assert
      expect(
        await screen.findByRole('dialog', { name: 'Hire into Engineering' }),
      ).toBeInTheDocument();
    });

    it('hangs the clock and the whiteboard on the wall, and opens the floor’s board from either', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      const scene = screen.getByRole('group', { name: 'The office on orders-api' });
      const clock = within(scene).getByRole('button', { name: 'Wall clock' });
      const board = within(scene).getByRole('button', { name: 'Open the whiteboard' });

      // Act
      await user.click(board);
      const opened = screen.getByRole('dialog', { name: 'Whiteboard' }).isConnected;
      await user.click(screen.getByRole('button', { name: 'Close the whiteboard' }));
      const closed = screen.queryByRole('dialog', { name: 'Whiteboard' });
      await user.click(clock);

      // Assert
      expect({
        opened,
        closed,
        reopened: screen.getByRole('dialog', { name: 'Whiteboard' }).isConnected,
      }).toEqual({
        opened: true,
        closed: null,
        reopened: true,
      });
    });
  });

  describe('wall screens', () => {
    const hung = {
      ...snapshot,
      apps: [
        anApp({
          id: 'notes',
          title: 'Release notes',
          wallFloors: ['floor-1'],
          stateMark: aStateMark('v0.42 drafted'),
        }),
        anApp({ id: 'gate', name: 'gate', title: 'Quality gate', running: ['refresh'] }),
      ],
    };

    it('hangs only the apps the floor hung on its wall, before the clock, with their state and status', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: hung });

      // Assert
      const scene = screen.getByRole('group', { name: 'The office on orders-api' });
      const wall = within(scene)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'))
        .slice(0, 3);
      const notes = within(scene).getByRole('button', { name: 'Open Release notes, up to date' });
      expect({
        wall,
        line: notes.textContent,
        status: notes.querySelector('[data-status]')?.getAttribute('fill'),
      }).toEqual({
        wall: ['Open Release notes, up to date', 'Wall clock', 'Open the whiteboard'],
        line: 'Release notes · v0.42 draftedRelease notesv0.42 drafted',
        status: 'var(--success)',
      });
    });

    it('cuts a long title to its screen, says when it has no state yet, and shows a failed run in red', () => {
      // Arrange
      const failing = {
        ...snapshot,
        apps: [
          anApp({
            title: 'Flaky tests of the whole release train',
            wallFloors: ['floor-1'],
            runs: [
              {
                command: 'refresh',
                at: '2026-12-18T10:00:00.000Z',
                by: 'you',
                ok: false,
                output: '',
              },
            ],
          }),
        ],
      };

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: failing });

      // Assert
      const flaky = screen.getByRole('button', {
        name: 'Open Flaky tests of the whole release train, its last run failed',
      });
      expect({
        texts: Array.from(flaky.querySelectorAll('text')).map((text) => text.textContent),
        status: flaky.querySelector('[data-status]')?.getAttribute('fill'),
      }).toEqual({ texts: ['Flaky tests o…', 'No state yet.'], status: 'var(--destructive)' });
    });

    it('opens the app’s screen from its screen on the wall, by click, Enter and Space', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: hung });
      const scene = screen.getByRole('group', { name: 'The office on orders-api' });
      const notes = within(scene).getByRole('button', { name: 'Open Release notes, up to date' });
      const opened = async (open: () => Promise<void> | void) => {
        open();
        const shown = (await screen.findByRole('dialog', { name: 'Release notes' })).isConnected;
        await user.keyboard('{Escape}');
        return shown && screen.queryByRole('dialog', { name: 'Release notes' }) === null;
      };

      // Act
      const results = [
        await opened(() => user.click(notes)),
        await opened(() => {
          fireEvent.keyDown(notes, { key: 'Enter' });
        }),
        await opened(() => {
          fireEvent.keyDown(notes, { key: ' ' });
        }),
      ];

      // Assert
      expect(results).toEqual([true, true, true]);
    });

    it('hangs an app from its pin, shows it on the wall, opens it from there, and takes it down again', async () => {
      // Arrange
      const apps = (wallFloors: string[]) => [
        anApp({
          id: 'notes',
          title: 'Release notes',
          wallFloors,
          stateMark: aStateMark('v0.42 drafted'),
        }),
      ];
      const client = new FakeOfficeClient();
      const { user } = renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: { ...snapshot, apps: apps([]) },
        client,
      });
      const scene = screen.getByRole('group', { name: 'The office on orders-api' });
      const wallApps = () =>
        within(scene).queryAllByRole('button', { name: /^Open Release notes/ }).length;
      const answer = (wallFloors: string[]) =>
        vi.spyOn(client, 'command').mockImplementationOnce(async () => {
          client.emit({ type: 'snapshot', snapshot: { ...snapshot, apps: apps(wallFloors) } });
          return Ok(null);
        });

      // Act
      const before = wallApps();
      answer(['floor-1']);
      await user.click(screen.getByRole('button', { name: 'Hang Release notes on the wall' }));
      const hung = await within(scene).findByRole('button', {
        name: 'Open Release notes, up to date',
      });
      await user.click(hung);
      const opened = (await screen.findByRole('dialog', { name: 'Release notes' })).isConnected;
      await user.keyboard('{Escape}');
      answer([]);
      await user.click(screen.getByRole('button', { name: 'Take Release notes off the wall' }));

      // Assert
      await waitFor(() => expect(wallApps()).toBe(0));
      expect({ before, opened }).toEqual({ before: 0, opened: true });
    });
  });

  describe('board', () => {
    beforeEach(() => localStorage.setItem(LOOK_KEY, 'board'));

    it('shows a card per person at work with their status, agent type, current task and what it needs, and the rest in the lounge', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      const cards = (name: string) =>
        within(screen.getByRole('region', { name }))
          .getAllByRole('listitem')
          .map((card) => card.textContent);
      expect({ engineering: cards('Engineering'), lounge: cards('Lounge') }).toEqual({
        engineering: [
          'AdaAdaWorkingSoftware EngineerFix the VAT rounding',
          'GraceGraceNeeds youSoftware EngineerAnswer meNeeds you · a question',
          'LinusLinusFailedSoftware EngineerBroken',
        ],
        lounge: ['BarbaraBarbaraNo taskSoftware EngineerWithout work · leaves in 20 h'],
      });
    });

    it('says on a lead’s card whom their work is with, and on a card that needs you what it needs', () => {
      // Arrange
      const delegating = {
        ...snapshot,
        tasks: [
          aTask({ status: 'idle' }),
          aTask({ id: 'part', staffId: 'staff-3', status: 'working', parentTaskId: 'task-1' }),
          aTask({
            id: 'task-2',
            staffId: 'staff-2',
            title: 'Answer me',
            status: 'waiting',
            pendingPermission: {
              id: 'p',
              title: 'Run tests',
              options: [],
              requestedAt: '2026-12-11T10:00:00.000Z',
            },
          }),
        ],
      };

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: delegating });

      // Assert
      const engineering = screen.getByRole('region', { name: 'Engineering' });
      expect({
        lead: within(engineering).getByText('Working · with Linus').isConnected,
        asks: within(engineering).getByText('Needs you · approve Run tests').isConnected,
      }).toEqual({ lead: true, asks: true });
    });

    it.each(['office', 'board'])(
      'names the sign of a lead waiting on a helper on the %s look by the state and its detail, not a pose',
      (look) => {
        // Arrange
        localStorage.setItem(LOOK_KEY, look);
        const helped = {
          ...snapshot,
          tasks: [
            aTask({ id: 'lead', status: 'idle' }),
            aTask({ id: 'part', staffId: 'staff-2', parentTaskId: 'lead', status: 'working' }),
          ],
        };

        // Act
        renderWithOffice(<FloorPage />, { ...route, snapshot: helped });
        const sign = document.querySelector('[data-sign-kind]');

        // Assert
        expect({
          name: sign?.getAttribute('aria-label'),
          tooltip: sign?.getAttribute('title') ?? sign?.querySelector('title')?.textContent,
        }).toEqual({ name: 'Working · with Grace', tooltip: 'Working · with Grace' });
      },
    );

    it('puts beside each portrait the sign the other looks show, named and with a tooltip', () => {
      // Arrange
      const busy = {
        ...snapshot,
        tasks: [aTask({ status: 'working', doing: 'running' }), ...snapshot.tasks.slice(1)],
      };

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: busy });

      // Assert
      const signs = Array.from(document.querySelectorAll('[data-sign-kind]'));
      expect(
        signs.map((sign) => ({
          kind: sign.getAttribute('data-sign-kind'),
          name: sign.getAttribute('aria-label'),
          tooltip: sign.getAttribute('title'),
          ring: sign instanceof HTMLElement ? sign.style.borderColor : undefined,
        })),
      ).toEqual([
        {
          kind: 'running',
          name: 'Working',
          tooltip: 'Working',
          ring: 'var(--sign-work)',
        },
        {
          kind: 'needsYou',
          name: 'Needs you · a question',
          tooltip: 'Needs you · a question',
          ring: 'var(--sign-hand)',
        },
        { kind: 'failed', name: 'Failed', tooltip: 'Failed', ring: 'var(--sign-failed)' },
        { kind: 'noTask', name: 'No task', tooltip: 'No task', ring: 'var(--sign-free)' },
      ]);
    });

    it('says on its pill what the sign beside the portrait shows, in the same colour', () => {
      // Arrange
      const mixed = {
        ...snapshot,
        tasks: [
          aTask({ status: 'stopped' }),
          aTask({
            id: 'task-2',
            staffId: 'staff-2',
            title: 'Answer me',
            status: 'idle',
            needsReply: [{ text: 'Which one?', options: [] }],
          }),
          aTask({
            id: 'task-3',
            staffId: 'staff-3',
            title: 'Ship it',
            status: 'working',
            doing: 'typing',
          }),
        ],
      };

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: mixed });

      // Assert
      const cards = within(screen.getByRole('region', { name: 'Engineering' })).getAllByRole(
        'listitem',
      );
      expect(
        cards.map((card) => {
          const pill = card.querySelector('[data-pill]');
          const dot = pill?.querySelector('i');
          return {
            sign: card.querySelector('[data-sign-kind]')?.getAttribute('aria-label'),
            pill: pill?.textContent,
            dot: dot instanceof HTMLElement ? dot.style.background : undefined,
            beating: dot?.classList.contains('motion-safe:animate-pulse'),
          };
        }),
      ).toEqual([
        {
          sign: 'Stopped',
          pill: 'Stopped',
          dot: 'var(--sign-quiet)',
          beating: false,
        },
        {
          sign: 'Needs you · a question',
          pill: 'Needs you',
          dot: 'var(--sign-hand)',
          beating: false,
        },
        { sign: 'Working', pill: 'Working', dot: 'var(--sign-work)', beating: true },
      ]);
    });

    it('moves a long pill below the name rather than cutting the name short', () => {
      // Arrange
      const ready = {
        ...snapshot,
        tasks: [aTask({ status: 'idle', review: { since: NOW, summary: 'Done', checks: [] } })],
      };

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: ready });

      // Assert
      const [card] = within(screen.getByRole('region', { name: 'Engineering' })).getAllByRole(
        'listitem',
      );
      const row = card?.querySelector('[data-pill]')?.parentElement;
      expect({
        pill: card?.querySelector('[data-pill]')?.textContent,
        wraps: row?.classList.contains('flex-wrap'),
      }).toEqual({ pill: 'Ready for review', wraps: true });
    });

    it('fills the sign of finished work on its card with its colour', () => {
      // Arrange
      const finished = {
        ...snapshot,
        tasks: [
          aTask({
            status: 'idle',
            review: { since: '2026-12-11T10:00:00.000Z', summary: 'Done', checks: [] },
          }),
        ],
      };

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: finished });

      // Assert
      const done = screen.getByRole('img', { name: 'Ready for review' });
      expect({ fill: done.style.background, ink: done.style.color }).toEqual({
        fill: 'var(--sign-done)',
        ink: 'var(--card)',
      });
    });

    it('offers no hiring into the director’s office', () => {
      // Arrange
      const office = {
        ...snapshot,
        floors: snapshot.floors.map((floor) => ({
          ...floor,
          departments: [
            ...floor.departments,
            {
              id: 'dep-d',
              name: "Director's office",
              color: 'rose' as const,
              director: true as const,
            },
          ],
        })),
        staff: [...snapshot.staff, aPerson({ id: 'staff-9', name: 'Dora', departmentId: 'dep-d' })],
      };

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: office });

      // Assert
      expect({
        director: screen.queryByRole('button', { name: "Hire: Director's office" }),
        engineering: screen.getByRole('button', { name: 'Hire: Engineering' }).isConnected,
      }).toEqual({ director: null, engineering: true });
    });

    it('marks the floor’s lead on their card, first in their department', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: led });

      // Assert
      const first = within(screen.getByRole('region', { name: 'Engineering' })).getAllByRole(
        'listitem',
      )[0];
      expect(first?.textContent).toBe(
        'GraceGraceFloor directorNeeds youSoftware EngineerAnswer meNeeds you · a question',
      );
    });

    it('says when everyone has work', () => {
      // Arrange
      const busy = {
        ...snapshot,
        staff: snapshot.staff.filter((person) => person.name !== 'Barbara'),
      };

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: busy });

      // Assert
      expect(
        within(screen.getByRole('region', { name: 'Lounge' })).getByText('Everyone has work.'),
      ).toBeInTheDocument();
    });

    it('fires the lounge from its header once confirmed', async () => {
      // Arrange
      const { user, client } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      const lounge = screen.getByRole('region', { name: 'Lounge' });

      // Act
      await user.click(within(lounge).getByRole('button', { name: 'Fire everyone in the lounge' }));
      const dialog = await screen.findByRole('dialog', { name: 'Fire the person in the lounge?' });
      await user.click(within(dialog).getByRole('button', { name: 'Fire 1 person' }));

      // Assert
      expect(client.commands.filter((command) => command.name === 'staff.fireLounge')).toEqual([
        { name: 'staff.fireLounge', input: { floorId: 'floor-1', staffIds: ['staff-4'] } },
      ]);
    });

    it('fires nobody when the firing opened from the lounge header is cancelled', async () => {
      // Arrange
      const { user, client } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      const lounge = screen.getByRole('region', { name: 'Lounge' });
      await user.click(within(lounge).getByRole('button', { name: 'Fire everyone in the lounge' }));
      const dialog = await screen.findByRole('dialog', { name: 'Fire the person in the lounge?' });

      // Act
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

      // Assert
      expect({
        dialog: screen.queryByRole('dialog'),
        fired: client.commands.filter((command) => command.name === 'staff.fireLounge'),
      }).toEqual({ dialog: null, fired: [] });
    });

    it('names the firing in the lounge header in Portuguese', () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      act(() => {
        void i18n.changeLanguage('pt-PT');
      });

      // Assert
      const lounge = screen.getByRole('region', { name: 'Sala de descanso' });
      expect(
        within(lounge).getByRole('button', {
          name: 'Despedir todos os que estão na sala de descanso',
        }).title,
      ).toBe('Despedir todos os que estão na sala de descanso');
    });

    it('offers no firing in the lounge header when everyone has work', () => {
      // Arrange
      const busy = {
        ...snapshot,
        staff: snapshot.staff.filter((person) => person.name !== 'Barbara'),
      };

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: busy });

      // Assert
      expect(
        within(screen.getByRole('region', { name: 'Lounge' })).queryByRole('button'),
      ).toBeNull();
    });

    it('says on their card when someone without work leaves', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      await user.click(screen.getByRole('radio', { name: 'Board' }));

      // Assert
      expect(screen.getByText('Without work · leaves in 20 h')).toBeInTheDocument();
    });

    it.each([
      {
        language: 'en',
        board: 'Board',
        labels: ['Queued', 'Working', 'Needs you', 'Failed', 'Ready for review', 'Next round'],
      },
      {
        language: 'pt-PT',
        board: 'Quadro',
        labels: [
          'Na fila',
          'A trabalhar',
          'Precisa de si',
          'Falhou',
          'Pronto para revisão',
          'Próxima ronda',
        ],
      },
    ])(
      'labels each whiteboard counter in words a sighted user reads, not only for screen readers ($language)',
      async ({ language, board, labels }) => {
        // Arrange
        await act(() => i18n.changeLanguage(language));
        const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

        // Act
        await user.click(screen.getByRole('radio', { name: board }));

        // Assert
        const shown = within(screen.getByRole('button', { name: i18n.t('living.board.open') }))
          .getAllByRole('listitem')
          .map((lane) => lane.querySelector('[data-lane-label]'));
        expect({
          labels: shown.map((label) => label?.textContent),
          hidden: shown.filter((label) => label?.className.includes('sr-only')).length,
        }).toEqual({
          labels,
          hidden: 0,
        });
        await act(() => i18n.changeLanguage('en'));
      },
    );

    it('sets the clock and the whiteboard side by side only where the board itself is wide enough, so a narrow column with the side pane open stacks them', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      await user.click(screen.getByRole('radio', { name: 'Board' }));

      // Assert
      const cards = screen.getByRole('button', { name: i18n.t('living.board.open') })
        .parentElement!;
      expect({
        measured: cards.parentElement?.classList.contains('@container'),
        columns: [...cards.classList].filter((name) => name.includes('grid-cols')),
      }).toEqual({ measured: true, columns: ['@lg:grid-cols-2'] });
    });

    it('says when a department is empty', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      expect(
        within(screen.getByRole('region', { name: 'Quality and assurance team' })).getByText(
          'Nobody here yet.',
        ),
      ).toBeInTheDocument();
    });

    it('shows a person whose agent type is gone', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: aSnapshot({ agentTypes: [] }) });

      // Assert
      expect(screen.getByRole('button', { name: /Ada/ })).toHaveTextContent(/^AdaAdaNo task$/);
    });

    it('opens a person from their card', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      await user.click(screen.getByRole('button', { name: /Linus/ }));

      // Assert
      expect(followed(snapshot)).toBe('Linus');
    });

    it('hires into a department', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      await user.click(screen.getByRole('button', { name: 'Hire: Engineering' }));

      // Assert
      expect(
        await screen.findByRole('dialog', { name: 'Hire into Engineering' }),
      ).toBeInTheDocument();
    });

    it('edits a department from its menu', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      await user.click(screen.getByRole('button', { name: 'Department options: Engineering' }));
      await user.click(screen.getByRole('menuitem', { name: 'Edit department' }));

      // Assert
      expect(await screen.findByRole('dialog', { name: 'Edit department' })).toBeInTheDocument();
    });

    it('removes a department from its menu', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Act
      await user.click(
        screen.getByRole('button', { name: 'Department options: Quality and assurance team' }),
      );
      await user.click(screen.getByRole('menuitem', { name: 'Remove department' }));

      // Assert
      expect(
        await screen.findByRole('dialog', { name: 'Remove Quality and assurance team?' }),
      ).toBeInTheDocument();
    });

    it('shows the floor’s clock and whiteboard above the board, and opens the full board from either', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      const clock = screen.getByRole('button', { name: 'Wall clock' });
      const board = screen.getByRole('button', { name: 'Open the whiteboard' });

      // Act
      const columns = within(board).getAllByRole('listitem').length;
      await user.click(board);
      const opened = screen.getByRole('dialog', { name: 'Whiteboard' }).isConnected;
      await user.click(screen.getByRole('button', { name: 'Close the whiteboard' }));
      await user.click(clock);

      // Assert
      expect({
        columns,
        opened,
        reopened: screen.getByRole('dialog', { name: 'Whiteboard' }).isConnected,
      }).toEqual({
        columns: 6,
        opened: true,
        reopened: true,
      });
    });

    it('counts the next round down on the clock card, says when it is due, and when there is none', () => {
      // Arrange
      const inMinutes = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
      const withRound = (nextRunAt: string) =>
        aSnapshot({
          floors: snapshot.floors,
          staff: [aPerson()],
          tasks: [
            aTask({
              status: 'idle',
              title: 'Watch issues',
              repeat: {
                instruction: 'Check',
                everySeconds: 600,
                paused: false,
                runs: 1,
                nextRunAt,
              },
            }),
          ],
        });
      const clock = () => screen.getByRole('button', { name: 'Wall clock' }).textContent;

      // Act
      const soon = renderWithOffice(<FloorPage />, { ...route, snapshot: withRound(inMinutes(5)) });
      const inFive = clock();
      soon.unmount();
      const now = renderWithOffice(<FloorPage />, { ...route, snapshot: withRound(inMinutes(-1)) });
      const due = clock();
      now.unmount();
      renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: aSnapshot({ floors: snapshot.floors, staff: [aPerson()] }),
      });

      // Assert
      expect({
        inFive: inFive?.includes('Next round in 5 minutes'),
        due: due?.includes('Next round is due now'),
        none: clock()?.includes('No rounds coming up'),
      }).toEqual({ inFive: true, due: true, none: true });
    });
  });

  describe('queue', () => {
    const queued = aSnapshot({
      staff: [aPerson()],
      tasks: [
        aTask({
          id: 'task-new',
          title: 'Newer',
          status: 'queued',
          updatedAt: '2026-12-11T11:00:00.000Z',
        }),
        aTask({
          id: 'task-old',
          title: 'Older',
          status: 'queued',
          staffId: 'gone',
          updatedAt: '2026-12-11T09:00:00.000Z',
        }),
      ],
    });

    it('starts collapsed, saying only how many tasks wait', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: queued });

      // Assert
      const tray = screen.getByRole('complementary', { name: 'Queued' });
      expect({
        toggle: within(tray)
          .getByRole('button', { name: 'Queued · 2' })
          .getAttribute('aria-expanded'),
        buttons: within(tray).getAllByRole('button').length,
      }).toEqual({ toggle: 'false', buttons: 1 });
    });

    it('lists the tasks waiting for someone, oldest first, once opened, and folds them away again', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: queued });
      const tray = screen.getByRole('complementary', { name: 'Queued' });

      // Act
      await user.click(within(tray).getByRole('button', { name: 'Queued · 2' }));
      const opened = within(tray)
        .getAllByRole('button')
        .map((button) => button.textContent);
      await user.click(within(tray).getByRole('button', { name: 'Queued · 2' }));

      // Assert
      expect({ opened, closed: within(tray).getAllByRole('button').length }).toEqual({
        opened: [
          'Queued · 2',
          'OlderQueued · for …, after their current work',
          '',
          'NewerQueued · for Ada, after their current work',
          '',
        ],
        closed: 1,
      });
    });

    it('wraps a queued task’s title and whom it waits for onto more lines, never cutting them off', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: queued });
      const tray = screen.getByRole('complementary', { name: 'Queued' });

      // Act
      await user.click(within(tray).getByRole('button', { name: 'Queued · 2' }));
      const lines = [
        within(tray).getByText('Newer'),
        within(tray).getByText('Queued · for Ada, after their current work'),
      ];

      // Assert
      expect(
        lines.map((line) => ({
          cut: line.classList.contains('truncate'),
          wraps: line.classList.contains('break-words'),
        })),
      ).toEqual([
        { cut: false, wraps: true },
        { cut: false, wraps: true },
      ]);
    });

    it('makes a queued task the next to start, and marks the one made next', async () => {
      // Arrange
      const snapshot = aSnapshot({
        staff: [aPerson()],
        tasks: [
          aTask({
            id: 'task-new',
            title: 'Newer',
            status: 'queued',
            updatedAt: '2026-12-11T11:00:00.000Z',
          }),
          aTask({
            id: 'task-next',
            title: 'Urgent',
            status: 'queued',
            prioritisedAt: '2026-12-11T12:00:00.000Z',
          }),
        ],
      });
      const { user, client } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      const tray = screen.getByRole('complementary', { name: 'Queued' });
      await user.click(within(tray).getByRole('button', { name: 'Queued · 2' }));

      // Act
      await user.click(within(tray).getByRole('button', { name: 'Make “Newer” next' }));

      // Assert
      expect({
        commands: client.commands.filter((command) => command.name === 'tasks.prioritise'),
        offered: within(tray).queryByRole('button', { name: 'Make “Urgent” next' }),
        rows: within(tray)
          .getAllByRole('listitem')
          .map((row) => row.textContent),
      }).toEqual({
        commands: [{ name: 'tasks.prioritise', input: { taskId: 'task-new' } }],
        offered: null,
        rows: [
          'UrgentNextQueued · for Ada, after their current work',
          'NewerQueued · for Ada, after their current work',
        ],
      });
    });

    it('opens a queued task', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: queued });
      await user.click(screen.getByRole('button', { name: 'Queued · 2' }));

      // Act
      await user.click(screen.getByRole('button', { name: /^Newer/ }));

      // Assert
      expect(locationSpy.current).toBe('/floors/floor-1?person=staff-1&task=task-new');
    });

    it('says what type a task without a person waits for, and opens it on its own', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: aSnapshot({
          tasks: [
            aTask({
              id: 'task-a',
              title: 'Typed',
              status: 'queued',
              staffId: undefined,
              updatedAt: '2026-12-11T09:00:00.000Z',
            }),
            aTask({
              id: 'task-b',
              title: 'Untyped',
              status: 'queued',
              staffId: undefined,
              agentTypeId: 'gone',
            }),
          ],
        }),
      });

      await user.click(screen.getByRole('button', { name: 'Queued · 2' }));

      // Act
      await user.click(screen.getByRole('button', { name: /^Typed/ }));

      // Assert
      expect({
        waiting: screen.getAllByText(/Queued · goes to/).map((line) => line.textContent),
        location: locationSpy.current,
      }).toEqual({
        waiting: [
          'Queued · goes to Software Engineer when a slot opens',
          'Queued · goes to gone when a slot opens',
        ],
        location: '/floors/floor-1?task=task-a',
      });
    });

    it('shows the tasks the office is still starting, and cancels one', async () => {
      // Arrange
      const { user, client, store } = renderWithOffice(<FloorPage />, { ...route, snapshot });
      client.hold('starts');
      void store.startTask({
        floorId: 'floor-1',
        prompt: 'Tidy the docs\nand more',
        target: { kind: 'auto' },
      });
      const tray = await screen.findByRole('complementary', { name: 'Queued' });

      // Act
      await user.click(
        within(tray).getByRole('button', { name: 'Cancel starting “Tidy the docs”' }),
      );

      // Assert
      expect({
        status: within(tray).getByRole('status').textContent,
        cancel: within(tray)
          .getByRole('button', { name: /Cancel starting/ })
          .hasAttribute('disabled'),
        sent: client.commands.at(-1)?.name,
      }).toEqual({
        status: 'Tidy the docsCancelling…Cancel',
        cancel: true,
        sent: 'tasks.cancelStart',
      });
      client.release('starts');
    });

    it('stays out of the way when nothing is queued', () => {
      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot });

      // Assert
      expect(screen.queryByRole('complementary', { name: 'Queued' })).not.toBeInTheDocument();
    });
  });
});
