import { act, screen, within } from '@testing-library/react';

import { aCapability, aFloor, aPerson, aSnapshot, aTask } from '../../../test/fixtures';
import { DOCK_KEY, LAST_FLOOR_KEY } from '../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../test/renderWithOffice';
import { AppRoutes } from './AppRoutes';

describe('AppRoutes', () => {
  it('waits for the office before showing it', () => {
    // Act
    renderWithOffice(<AppRoutes />, { snapshot: null });

    // Assert
    expect(screen.getByRole('status')).toHaveTextContent('Opening the office…');
  });

  it('says it is reconnecting when the office is offline before the first snapshot', async () => {
    // Arrange
    const { client } = renderWithOffice(<AppRoutes />, { snapshot: null });

    // Act
    act(() => client.status('offline'));

    // Assert
    expect(await screen.findByRole('status')).toHaveTextContent('Reconnecting to the office…');
  });

  it('opens a fresh browser the way the office kept it: floor, language and theme', async () => {
    // Arrange
    localStorage.clear();
    const snapshot = aSnapshot({
      floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })],
    });
    const preferences = { lastFloor: 'floor-2', language: 'pt-PT', theme: 'dark' };

    // Act
    const { theme } = renderWithOffice(<AppRoutes />, {
      snapshot: { ...snapshot, settings: { ...snapshot.settings, preferences } },
    });
    await screen.findByRole('heading', { name: 'billing' });

    // Assert
    expect({
      url: locationSpy.current,
      lang: document.documentElement.lang,
      dark: theme.classes.has('dark'),
    }).toEqual({
      url: '/floors/floor-2',
      lang: 'pt-PT',
      dark: true,
    });
  });

  it('opens the first floor from the home page', async () => {
    // Act
    renderWithOffice(<AppRoutes />);

    // Assert
    expect(await screen.findByRole('heading', { name: 'orders-api' })).toBeInTheDocument();
    expect(locationSpy.current).toBe('/floors/floor-1');
  });

  it('offers New task exactly once on a floor, in the top bar, and opens its dialog', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppRoutes />, { route: '/floors/floor-1', dialogs: false });
    await screen.findByRole('heading', { name: 'orders-api' });
    const buttons = screen.getAllByRole('button', { name: 'New task' });

    // Act
    await user.click(buttons[0] ?? document.body);

    // Assert
    expect({
      count: buttons.length,
      inTopBar: buttons[0]?.closest('header') !== null,
      dialog: (await screen.findByRole('dialog', { name: 'New task' })).isConnected,
    }).toEqual({ count: 1, inTopBar: true, dialog: true });
  });

  it('opens on the floor shown last while it is open, and remembers the floor shown', async () => {
    // Arrange
    localStorage.setItem(LAST_FLOOR_KEY, 'floor-2');
    const snapshot = aSnapshot({
      floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })],
    });

    // Act
    renderWithOffice(<AppRoutes />, { snapshot });
    await screen.findByRole('heading', { name: 'billing' });
    const opened = locationSpy.current;
    localStorage.setItem(LAST_FLOOR_KEY, 'gone');
    renderWithOffice(<AppRoutes />, { snapshot, route: '/floors/floor-1' });
    await screen.findByRole('heading', { name: 'orders-api' });

    // Assert
    expect({ opened, remembered: localStorage.getItem(LAST_FLOOR_KEY) }).toEqual({
      opened: '/floors/floor-2',
      remembered: 'floor-1',
    });
  });

  it('welcomes an office without floors and offers to open a folder', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppRoutes />, {
      snapshot: aSnapshot({ floors: [], staff: [] }),
      dialogs: false,
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Open a folder as your first floor' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'Add a floor' })).toBeInTheDocument();
    expect(screen.queryByText('Floors')).not.toBeInTheDocument();
  });

  it('warns while the office reconnects', async () => {
    // Arrange
    const { client } = renderWithOffice(<AppRoutes />, { route: '/library' });

    // Act
    act(() => client.status('offline'));

    // Assert
    expect(await screen.findByRole('alert')).toHaveTextContent('Reconnecting to the office…');
  });

  it.each([
    ['/harnesses', 'Harnesses'],
    ['/floors/floor-1/tasks', 'Tasks'],
    ['/floors/floor-1/files', 'Files'],
  ])('shows %s', async (route, heading) => {
    // Act
    renderWithOffice(<AppRoutes />, { route });

    // Assert
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
  });

  it.each([
    ['/agent-types', '/library?tab=agentTypes'],
    ['/floors/floor-1/rules', '/library?tab=rules'],
    ['/floors/floor-1/guard-rails', '/library?tab=rules'],
  ])('redirects %s to the library', async (route, to) => {
    // Act
    renderWithOffice(<AppRoutes />, { route });

    // Assert
    expect(await screen.findByRole('heading', { level: 1, name: 'Library' })).toBeInTheDocument();
    expect(locationSpy.current).toBe(to);
  });

  describe('happy path', () => {
    it('opens a floor’s rules link on that floor’s rules section it names, though another floor was shown last', async () => {
      // Arrange
      localStorage.setItem(LAST_FLOOR_KEY, 'floor-1');
      const snapshot = aSnapshot({
        floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })],
        spec: [
          aCapability({ id: 'checkout', name: 'Checkout' }),
          aCapability({ id: 'invoices', floorId: 'floor-2', name: 'Invoices' }),
        ],
      });

      // Act
      renderWithOffice(<AppRoutes />, { snapshot, route: '/floors/floor-2/rules?rules=spec' });
      await screen.findByRole('heading', { level: 1, name: 'Library' });
      await screen.findByRole('radio', { name: /^Spec/ });

      // Assert
      expect({
        url: locationSpy.current,
        spec: screen.getByRole('radio', { name: /^Spec/ }).getAttribute('aria-checked'),
        floor: screen.queryByRole('listitem', { name: 'Invoices' })?.isConnected,
        other: screen.queryByRole('listitem', { name: 'Checkout' }),
        remembered: localStorage.getItem(LAST_FLOOR_KEY),
      }).toEqual({
        url: '/library?tab=rules&rules=spec',
        spec: 'true',
        floor: true,
        other: null,
        remembered: 'floor-2',
      });
    });
  });

  it('leads from the flow on the side pane, collapsed until opened, to a task page that opens on its flow', async () => {
    // Arrange
    const snapshot = aSnapshot({
      staff: [
        aPerson(),
        aPerson({ id: 'staff-2', name: 'Grace' }),
        aPerson({ id: 'staff-3', name: 'Frances' }),
      ],
      tasks: [
        aTask({ id: 'lead', staffId: 'staff-3', title: 'RTS game', status: 'idle' }),
        aTask({ id: 'part', staffId: 'staff-1', title: 'Game logic', parentTaskId: 'lead' }),
        aTask({
          id: 'tests',
          staffId: 'staff-2',
          title: 'Contract tests',
          parentTaskId: 'part',
          status: 'idle',
        }),
      ],
    });
    localStorage.setItem(
      DOCK_KEY,
      JSON.stringify({ open: true, pane: 'people', width: 500, people: ['staff-1'], designs: [] }),
    );
    const { user } = renderWithOffice(<AppRoutes />, {
      route: '/floors/floor-1/tasks/tests',
      snapshot,
    });
    await user.click(await screen.findByRole('radio', { name: 'Conversation' }));
    const card = screen.getByRole('article', { name: 'Ada' });
    const sideFlow = within(card).getByRole('group', { name: 'Flow' });
    const collapsed = !sideFlow.hasAttribute('open');

    // Act
    await user.click(within(sideFlow).getByText('Flow'));
    await user.click(
      within(within(card).getByRole('region', { name: 'Flow' })).getByRole('button', {
        name: /RTS game/,
      }),
    );

    // Assert
    expect({
      collapsed,
      url: locationSpy.current,
      title: (await screen.findByRole('heading', { level: 3, name: 'RTS game' })).isConnected,
      flowTab: screen.getByRole('radio', { name: 'Flow' }).getAttribute('aria-checked'),
    }).toEqual({
      collapsed: true,
      url: '/floors/floor-1/tasks/lead',
      title: true,
      flowTab: 'true',
    });
  });

  it('sends unknown addresses home', async () => {
    // Act
    renderWithOffice(<AppRoutes />, { route: '/nowhere' });

    // Assert
    expect(await screen.findByRole('heading', { name: 'orders-api' })).toBeInTheDocument();
  });

  it('opens the docs', async () => {
    // Act
    renderWithOffice(<AppRoutes />, { route: '/docs' });

    // Assert
    expect(await screen.findByRole('heading', { name: 'Docs', level: 1 })).toBeInTheDocument();
  });
});
