import { screen, within } from '@testing-library/react';

import { aSnapshot } from '../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../test/renderWithOffice';
import { Dock } from '../../dock/Dock';
import i18n, { currentLanguage } from '../../i18n/i18n';
import { THEME_KEY } from '../../theme/Theme';
import { AppBar } from './AppBar';

const onFloor = { route: '/floors/floor-1', path: '/floors/:floorId' };

describe('MenuSheet', () => {
  afterEach(() => {
    localStorage.clear();
    void i18n.changeLanguage('en');
  });

  it('holds what the bar has no room for on small screens: the pages, the floors, the dock, language and theme', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, onFloor);

    // Act
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Assert
    const menu = screen.getByRole('dialog', { name: 'Menu' });
    const pages = within(within(menu).getByRole('navigation', { name: 'Main' })).getAllByRole('link');
    expect({
      pages: pages.map((link) => link.textContent),
      tooltips: pages.map((link) => link.getAttribute('title')),
      floors: within(within(menu).getByRole('complementary', { name: 'Floors' })).getAllByRole('link').length,
      dock: within(within(menu).getByRole('region', { name: 'Dock' }))
        .getAllByRole('button')
        .map((button) => button.textContent),
      language: within(menu).getByRole('button', { name: 'English' }).getAttribute('aria-pressed'),
      theme: within(menu).getByRole('button', { name: 'System' }).getAttribute('aria-pressed'),
    }).toEqual({
      pages: ['Office', 'Tasks', 'Review', 'Files', 'Library', 'Harnesses', 'Usage'],
      tooltips: Array(7).fill(null),
      floors: 1,
      dock: ['Terminal', 'Browser', 'Chat', 'People', 'Apps', 'Designs', 'Presentations'],
      language: 'true',
      theme: 'true',
    });
  });

  it('opens a dock pane and gets out of the way', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <>
        <AppBar />
        <Dock />
      </>,
      onFloor,
    );
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Act
    await user.click(within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('button', { name: 'Chat' }));

    // Assert
    expect({
      menu: screen.queryByRole('dialog', { name: 'Menu' }),
      pane: screen.getByRole('tab', { name: 'Chat' }).getAttribute('aria-selected'),
    }).toEqual({ menu: null, pane: 'true' });
  });

  it('changes the language and the theme', async () => {
    // Arrange
    const { user, theme } = renderWithOffice(<AppBar />, onFloor);
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Act
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Dark' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Português' }));

    // Assert
    expect({
      theme: theme.values.get(THEME_KEY),
      dark: theme.classes.has('dark'),
      language: currentLanguage(i18n.language),
      close: within(screen.getByRole('dialog')).getByRole('button', { name: 'Fechar' }).tagName,
    }).toEqual({
      theme: 'dark',
      dark: true,
      language: 'pt-PT',
      close: 'BUTTON',
    });
  });

  it('closes when the user goes to another page', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, onFloor);
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Act
    await user.click(within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('link', { name: 'Library' }));

    // Assert
    expect({ menu: screen.queryByRole('dialog'), at: locationSpy.current }).toEqual({ menu: null, at: '/library' });
  });

  it('leaves out the floors and the dock when the office has no floor', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, { snapshot: aSnapshot({ floors: [] }) });

    // Act
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Assert
    const menu = screen.getByRole('dialog', { name: 'Menu' });
    expect({
      floors: within(menu).queryByRole('complementary'),
      dock: within(menu).queryByRole('region', { name: 'Dock' }),
    }).toEqual({ floors: null, dock: null });
  });
});
