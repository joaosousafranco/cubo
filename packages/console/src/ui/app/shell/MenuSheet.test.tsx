import { act, screen, waitFor, within } from '@testing-library/react';
import { aSnapshot } from '../../../../test/fixtures';
import { eventually } from '../../../../test/flush';
import { THEME_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { Dock } from '../../components/dock/Dock';
import i18n, { currentLanguage } from '../../i18n/i18n';
import { AppBar } from './AppBar';

const onFloor = { route: '/floors/floor-1', path: '/floors/:floorId' };

describe('MenuSheet', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('holds what the bar has no room for on small screens: the pages, the floors, the dock, language and theme', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, onFloor);

    // Act
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Assert
    const menu = screen.getByRole('dialog', { name: 'Menu' });
    const pages = within(within(menu).getByRole('navigation', { name: 'Main' })).getAllByRole(
      'link',
    );
    expect({
      pages: pages.map((link) => link.textContent),
      tooltips: pages.map((link) => link.getAttribute('title')),
      floors: within(within(menu).getByRole('complementary', { name: 'Floors' })).getAllByRole(
        'link',
      ).length,
      dock: within(within(menu).getByRole('region', { name: 'Dock' }))
        .getAllByRole('button')
        .map((button) => button.textContent),
      language: within(menu).getByRole('button', { name: 'English' }).getAttribute('aria-pressed'),
      theme: within(menu).getByRole('button', { name: 'System' }).getAttribute('aria-pressed'),
    }).toEqual({
      pages: ['Office', 'Tasks', 'Review', 'Files', 'Library', 'Harnesses', 'Usage', 'Docs'],
      tooltips: Array(8).fill(null),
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
    await user.click(
      within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('button', { name: 'Chat' }),
    );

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
      theme: localStorage.getItem(THEME_KEY),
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

  it('gets out of the way when a dialog opens from it, such as a floor’s settings', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, onFloor);
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));
    const menu = screen.getByRole('dialog', { name: 'Menu' });

    // Act
    await user.click(within(menu).getByRole('button', { name: /^Floor options/ }));
    await user.click(await screen.findByRole('menuitem', { name: 'Floor settings' }));

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Menu' })).toBeNull());
  });

  it('closes when the user goes to another page', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, onFloor);
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Act
    await user.click(
      within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('link', { name: 'Library' }),
    );

    // Assert
    expect({ menu: screen.queryByRole('dialog'), at: locationSpy.current }).toEqual({
      menu: null,
      at: '/library',
    });
  });

  it('closes on Escape and gives the focus back to the menu button', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, onFloor);
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Act
    await user.keyboard('{Escape}');

    // Assert
    expect({
      menu: screen.queryByRole('dialog', { name: 'Menu' }),
      focus: document.activeElement,
    }).toEqual({
      menu: null,
      focus: screen.getByRole('button', { name: 'Open the menu' }),
    });
  });

  it('opens the search from the menu, for the phones where the bar has no room for it', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, onFloor);
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Act
    await user.click(
      within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('button', { name: 'Search' }),
    );

    // Assert
    expect({
      menu: screen.queryByRole('dialog', { name: 'Menu' }),
      palette: (await screen.findByRole('dialog', { name: 'Search and commands' })).isConnected,
    }).toEqual({ menu: null, palette: true });
  });

  it('keeps the search, the slots and the settings in the menu for phones only, where the bar has none', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, onFloor);

    // Act
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Assert
    const menu = screen.getByRole('dialog', { name: 'Menu' });
    const block = within(menu).getByRole('button', { name: 'Search' }).parentElement;
    expect({
      phonesOnly: block?.className.split(' ').includes('sm:hidden'),
      holds: [
        within(menu).getByRole('button', { name: /^Slots/ }).parentElement,
        within(menu).getByRole('button', { name: 'Settings' }).parentElement,
      ].every((parent) => parent === block),
    }).toEqual({ phonesOnly: true, holds: true });
  });

  it('puts the focus in the search field when the search opens from the menu', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, onFloor);
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Act
    await user.click(
      within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('button', { name: 'Search' }),
    );

    // Assert
    const palette = await screen.findByRole('dialog', { name: 'Search and commands' });
    await eventually(() =>
      expect(document.activeElement).toBe(within(palette).getByRole('combobox')),
    );
  });

  it('gives the focus back to the menu button when the search opened from the menu closes', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, onFloor);
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('button', { name: 'Search' }),
    );
    await screen.findByRole('dialog', { name: 'Search and commands' });

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await eventually(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Open the menu' })),
    );
  });

  it('gives the focus to the menu button when the search closes while the menu is still sliding out', async () => {
    // Arrange
    // The test page paints no styles: the menu's panel plays a slide-in while open and a slide-out once closed, so
    // the sheet stays on the page, closed, as it does in a browser while it slides out.
    const paint = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      const painted = paint(element, pseudo);
      // The panel itself, not its overlay or the page around it.
      const isMenuPanel =
        element.matches('[role="dialog"]') && element.querySelector('h2')?.textContent === 'Menu';
      if (!isMenuPanel) return painted;
      return new Proxy(painted, {
        get: (target, key) => {
          if (key === 'animationName')
            return element.getAttribute('data-state') === 'closed' ? 'out' : 'in';
          const value: unknown = Reflect.get(target, key);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    });
    const { user } = renderWithOffice(<AppBar />, onFloor);
    const menuButton = screen.getByRole('button', { name: 'Open the menu' });
    await user.click(menuButton);
    await user.click(
      within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('button', { name: 'Search' }),
    );
    await screen.findByRole('dialog', { name: 'Search and commands' });

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await eventually(() => expect(document.activeElement).toBe(menuButton));
    expect(
      document.querySelector('[role="dialog"][data-state="closed"]')?.querySelector('h2')
        ?.textContent,
    ).toBe('Menu');
  });

  it('opens the office settings from the menu', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, onFloor);
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Act
    await user.click(
      within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('button', {
        name: 'Settings',
      }),
    );

    // Assert
    expect({
      menu: screen.queryByRole('dialog', { name: 'Menu' }),
      settings: (await screen.findByRole('dialog', { name: 'Office settings' })).isConnected,
    }).toEqual({ menu: null, settings: true });
  });

  it('shows the connection and the slots in the menu, and opens the slots there', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<AppBar />, onFloor);
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));
    const menu = screen.getByRole('dialog', { name: 'Menu' });
    const slots = within(menu).getByRole('button', { name: /^Slots/ });
    const closed = { text: slots.textContent, expanded: slots.getAttribute('aria-expanded') };

    // Act
    await user.click(slots);
    act(() => client.status('offline'));

    // Assert
    const panel = within(menu).getByRole('region', { name: 'Slots' });
    expect({
      closed,
      expanded: slots.getAttribute('aria-expanded'),
      controls: document.getElementById(slots.getAttribute('aria-controls') ?? '')?.contains(panel),
      // The menu scrolls; the panel inside it does not scroll on its own.
      scrollsOnItsOwn: panel.className.split(' ').includes('overflow-y-auto'),
      offline: (await within(menu).findByText(/^Reconnecting to the office…/)).textContent,
    }).toEqual({
      closed: { text: 'SlotsConnected · 0 of 3 slots in use', expanded: 'false' },
      expanded: 'true',
      controls: true,
      scrollsOnItsOwn: false,
      offline: 'Reconnecting to the office… · 0 of 3 slots in use',
    });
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
