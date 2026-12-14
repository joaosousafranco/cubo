import { screen } from '@testing-library/react';

import { aFloor, aSnapshot } from '../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../test/renderWithOffice';
import i18n from '../i18n/i18n';
import { AppRoutes } from './AppRoutes';
import { LAST_FLOOR_KEY } from './LastFloor';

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
    client.status('offline');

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
    expect({ url: locationSpy.current, lang: document.documentElement.lang, dark: theme.classes.has('dark') }).toEqual({
      url: '/floors/floor-2',
      lang: 'pt-PT',
      dark: true,
    });
    localStorage.clear();
    await i18n.changeLanguage('en');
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
    client.status('offline');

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

  it('sends unknown addresses home', async () => {
    // Act
    renderWithOffice(<AppRoutes />, { route: '/nowhere' });

    // Assert
    expect(await screen.findByRole('heading', { name: 'orders-api' })).toBeInTheDocument();
  });
});
