import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';

import { aSnapshot, aTask } from '../../../../test/fixtures';
import { THEME_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import i18n, { currentLanguage } from '../../i18n/i18n';
import { AppBar } from './AppBar';

describe('AppBar', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('links the floor’s pages and the library, and keeps the office’s setup under More', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, {
      route: '/floors/floor-1',
      path: '/floors/:floorId',
    });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const links = within(nav)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));

    // Act
    await user.click(within(nav).getByRole('button', { name: 'More' }));
    const more = screen.getAllByRole('menuitem').map((item) => item.textContent);
    await user.click(screen.getByRole('menuitem', { name: 'Harnesses' }));
    const current = within(nav)
      .getByRole('button', { name: 'More' })
      .className.includes('bg-accent');

    // Assert
    expect({ links, more, url: locationSpy.current, current }).toEqual({
      links: [
        '/floors/floor-1',
        '/floors/floor-1/tasks',
        '/review',
        '/floors/floor-1/files',
        '/library',
      ],
      more: ['Harnesses', 'Usage'],
      url: '/harnesses',
      current: true,
    });
  });

  it('starts a task on the floor open', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, {
      route: '/floors/floor-1',
      path: '/floors/:floorId',
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'New task' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'New task' })).toBeInTheDocument();
  });

  it('gives the bar’s links a tooltip, for the screens where they show only their icon', () => {
    // Act
    renderWithOffice(<AppBar />, { route: '/floors/floor-1', path: '/floors/:floorId' });

    // Assert
    expect(
      within(screen.getByRole('navigation', { name: 'Main' }))
        .getAllByRole('link')
        .slice(0, 2)
        .map((link) => [link.getAttribute('title'), link.getAttribute('aria-current')]),
    ).toEqual([
      ['Office', 'page'],
      ['Tasks', null],
    ]);
  });

  it('keeps Tasks current in a task’s room', () => {
    // Act
    renderWithOffice(<AppBar />, {
      route: '/floors/floor-1/tasks/task-1',
      path: '/floors/:floorId/tasks/:taskId',
    });

    // Assert
    expect(screen.getByRole('link', { name: 'Tasks' }).getAttribute('aria-current')).toBe('page');
  });

  it('leaves the floor pages out when there are no floors', () => {
    // Act
    renderWithOffice(<AppBar />, { snapshot: aSnapshot({ floors: [] }) });

    // Assert
    expect(screen.queryByRole('link', { name: 'Office' })).not.toBeInTheDocument();
  });

  it('keeps Docs under More when there are no floors, since no sidebar holds it', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, { snapshot: aSnapshot({ floors: [] }) });

    // Act
    await user.click(screen.getByRole('button', { name: 'More' }));

    // Assert
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Harnesses',
      'Usage',
      'Docs',
    ]);
  });

  it('shows how many people work at once out of the limit', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask(),
        aTask({ id: 'task-2' }),
        aTask({ id: 'task-3', staffId: 'staff-2', status: 'waiting' }),
        aTask({ id: 'task-4', staffId: 'staff-3', status: 'idle' }),
        aTask({ id: 'task-5', staffId: undefined, status: 'queued' }),
      ],
    });

    // Act
    renderWithOffice(<AppBar />, {
      snapshot: { ...snapshot, settings: { ...snapshot.settings, maxWorking: 2 } },
    });

    // Assert
    expect(screen.getByTitle('Connected · Slots in use: 2 of the 2 allowed')).toHaveTextContent(
      '2 of 2 slots in use',
    );
  });

  it('says how many slots are in use and the limit apart when the limit was lowered below them, in English and Portuguese', async () => {
    // Arrange
    renderWithOffice(<AppBar />, {
      snapshot: aSnapshot({
        tasks: [
          aTask(),
          aTask({ id: 'task-2', staffId: 'staff-2' }),
          aTask({ id: 'task-3', staffId: 'staff-3' }),
        ],
        settings: { ...aSnapshot().settings, maxWorking: 2 },
      }),
    });
    const english = screen.getByTitle('Connected · Slots in use: 3, over the limit of 2');

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const portuguese = screen.getByTitle('Ligado · Lugares ocupados: 3, acima do limite de 2');
    const portugueseText = portuguese.textContent;
    await act(() => i18n.changeLanguage('en'));

    // Assert
    expect({ english: english.textContent, portuguese: portugueseText }).toEqual({
      english: 'Connected3 in use · limit 2',
      portuguese: 'Ligado3 ocupados · limite 2',
    });
  });

  it('says the slots in use in Portuguese, not who is working', async () => {
    // Arrange
    renderWithOffice(<AppBar />, {
      snapshot: aSnapshot({
        tasks: [aTask({ status: 'working' })],
        settings: { ...aSnapshot().settings, maxWorking: 8 },
      }),
    });

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));

    // Assert
    expect(screen.getByTitle('Ligado · Lugares ocupados: 1 dos 8 permitidos')).toHaveTextContent(
      '1 de 8 lugares ocupados',
    );
  });

  it('says how many tasks the office is still starting', async () => {
    // Arrange
    const { client, store } = renderWithOffice(<AppBar />);
    client.hold('starts');

    // Act
    act(() => {
      void store.startTask({ floorId: 'floor-1', prompt: 'One', target: { kind: 'auto' } });
    });
    act(() => {
      void store.startTask({ floorId: 'floor-1', prompt: 'Two', target: { kind: 'auto' } });
    });

    // Assert
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Starting 2 tasks…'));
  });

  it('shows the words of the starting count only on the widest screens, as a tooltip and for screen readers below', async () => {
    // Arrange
    const { client, store } = renderWithOffice(<AppBar />);
    client.hold('starts');

    // Act
    act(() => {
      void store.startTask({ floorId: 'floor-1', prompt: 'One', target: { kind: 'auto' } });
    });

    // Assert
    const status = screen.getByRole('status');
    await waitFor(() => expect(status).toHaveTextContent('Starting 1 task…'));
    const shown = screen.getByTitle('Starting 1 task…');
    expect({
      readOnly: status.className.split(' '),
      shownHidden: shown.getAttribute('aria-hidden'),
      words: shown.textContent,
      wordsFrom: shown.querySelector('span')?.className.split(' '),
    }).toEqual({
      readOnly: ['sr-only'],
      shownHidden: 'true',
      words: 'Starting 1 task…',
      wordsFrom: ['hidden', '2xl:inline'],
    });
  });

  it('keeps an empty status on the page, out of the bar’s layout, so the starting count is announced when it comes', async () => {
    // Arrange
    const { client, store } = renderWithOffice(<AppBar />);
    const status = screen.getByRole('status');
    const before = {
      text: status.textContent,
      classes: status.className,
      title: status.getAttribute('title'),
    };
    client.hold('starts');

    // Act
    act(() => {
      void store.startTask({ floorId: 'floor-1', prompt: 'One', target: { kind: 'auto' } });
    });

    // Assert
    await waitFor(() => expect(status).toHaveTextContent('Starting 1 task…'));
    expect({ before, same: screen.getByRole('status') === status }).toEqual({
      before: { text: '', classes: 'sr-only', title: null },
      same: true,
    });
  });

  it('badges the Review link with how many packets wait', () => {
    // Act
    renderWithOffice(<AppBar />, {
      route: '/floors/floor-1',
      path: '/floors/:floorId',
      snapshot: aSnapshot({
        tasks: [
          aTask({
            status: 'idle',
            review: { since: '2026-12-11T09:00:00.000Z', summary: 'Done', checks: [] },
          }),
        ],
      }),
    });

    // Assert
    expect(screen.getByRole('link', { name: 'Review' })).toHaveTextContent('Review1');
  });

  it('counts the decisions waiting on the bell', () => {
    // Act
    renderWithOffice(<AppBar />, {
      snapshot: aSnapshot({
        tasks: [aTask({ status: 'working' }), aTask({ id: 'task-2', status: 'failed' })],
      }),
    });

    // Assert
    expect(screen.getByRole('button', { name: 'Attention: 1 decision waiting' })).toHaveTextContent(
      '1',
    );
  });

  it('shows whether the office is connected on the slots meter, with no dot of its own', async () => {
    // Arrange
    const { client } = renderWithOffice(<AppBar />);
    const online = screen.getByRole('button', { name: /^Connected/ });
    const dot = online.querySelector('[data-connection]')?.getAttribute('data-connection');

    // Act
    act(() => client.status('offline'));

    // Assert
    const offline = await screen.findByRole('button', { name: /^Reconnecting to the office…/ });
    expect({
      dot,
      title: offline.title,
      after: offline.querySelector('[data-connection]')?.getAttribute('data-connection'),
      status: screen.getByRole('status').textContent,
    }).toEqual({
      dot: 'online',
      title: 'Reconnecting to the office… · Slots in use: 0 of the 3 allowed',
      after: 'offline',
      status: '',
    });
  });

  it('leaves the search, the slots and the settings to the menu on phones, and keeps the rest in the bar', () => {
    // Act
    renderWithOffice(<AppBar />, { route: '/floors/floor-1', path: '/floors/:floorId' });

    // Assert
    const phone = (name: RegExp) =>
      screen.getByRole('button', { name }).className.split(' ').includes('max-sm:hidden');
    expect({
      search: phone(/^Search or do anything/),
      slots: phone(/^Connected/),
      settings: phone(/^Settings$/),
      menu: phone(/^Open the menu$/),
      attention: phone(/^Attention/),
      newTask: phone(/^New task$/),
      profile: phone(/^Your profile$/),
    }).toEqual({
      search: true,
      slots: true,
      settings: true,
      menu: false,
      attention: false,
      newTask: false,
      profile: false,
    });
  });

  it('has no New task off a floor, and keeps the other controls where they are', () => {
    // Act
    renderWithOffice(<AppBar />, { snapshot: aSnapshot({ floors: [] }) });

    // Assert
    const phone = (name: RegExp) =>
      screen.getByRole('button', { name }).className.split(' ').includes('max-sm:hidden');
    expect({
      newTask: screen.queryByRole('button', { name: 'New task' }),
      search: phone(/^Search or do anything/),
      slots: phone(/^Connected/),
      settings: phone(/^Settings$/),
      menu: phone(/^Open the menu$/),
      attention: phone(/^Attention/),
      profile: phone(/^Your profile$/),
    }).toEqual({
      newTask: null,
      search: true,
      slots: true,
      settings: true,
      menu: false,
      attention: false,
      profile: false,
    });
  });

  it('does not repeat in the menu what stays in the bar', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, {
      route: '/floors/floor-1',
      path: '/floors/:floorId',
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));

    // Assert
    const menu = screen.getByRole('dialog', { name: 'Menu' });
    expect({
      newTask: within(menu).queryByRole('button', { name: 'New task' }),
      attention: within(menu).queryByRole('button', { name: /^Attention/ }),
      profile: within(menu).queryByRole('button', { name: 'Your profile' }),
    }).toEqual({ newTask: null, attention: null, profile: null });
  });

  it('opens the search with Ctrl K and ⌘K, which work with the search button hidden', async () => {
    // Arrange
    renderWithOffice(<AppBar />);

    // Act
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const ctrl = (await screen.findByRole('dialog', { name: 'Search and commands' })).isConnected;
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.keyDown(window, { key: 'K', metaKey: true });
    const meta = (await screen.findByRole('dialog', { name: 'Search and commands' })).isConnected;

    // Assert
    expect({ ctrl, meta }).toEqual({ ctrl: true, meta: true });
  });

  it('shares the search between the menu and the keyboard: Ctrl K closes what the menu opened', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />);
    await user.click(screen.getByRole('button', { name: 'Open the menu' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('button', { name: 'Search' }),
    );
    const opened = (await screen.findByRole('dialog', { name: 'Search and commands' })).isConnected;

    // Act
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Assert
    expect({ opened, after: screen.queryByRole('dialog') }).toEqual({ opened: true, after: null });
  });

  it('opens the office settings', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />);

    // Act
    await user.click(screen.getByRole('button', { name: 'Settings' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'Office settings' })).toBeInTheDocument();
  });

  describe('language', () => {
    it('switches the whole app to Portuguese and remembers it', async () => {
      // Arrange
      const { user } = renderWithOffice(<AppBar />);

      // Act
      await user.click(screen.getByRole('button', { name: 'Your profile' }));
      await user.click(screen.getByRole('radio', { name: 'Português' }));

      // Assert
      expect({
        files: screen.getByRole('link', { name: /Ficheiros/ }).textContent,
        stored: localStorage.getItem('cubo.language'),
        lang: document.documentElement.lang,
      }).toEqual({ files: 'Ficheiros', stored: 'pt-PT', lang: 'pt-PT' });
    });

    it('marks the language in use', async () => {
      // Arrange
      const { user } = renderWithOffice(<AppBar />);

      // Act
      await user.click(screen.getByRole('button', { name: 'Your profile' }));

      // Assert
      expect(
        within(screen.getByRole('radiogroup', { name: 'Language' }))
          .getAllByRole('radio')
          .map((item) => [item.textContent, item.getAttribute('aria-checked')]),
      ).toEqual([
        ['English', 'true'],
        ['Português', 'false'],
      ]);
    });

    it.each([
      ['pt-PT', 'pt-PT'],
      ['pt-BR', 'pt-PT'],
      ['pt', 'pt-PT'],
      ['en-GB', 'en'],
      ['de', 'en'],
    ])('shows %s readers the app in %s', (tag, language) => {
      // Act
      const shown = currentLanguage(tag);

      // Assert
      expect(shown).toBe(language);
    });
  });

  describe('theme', () => {
    it('follows the computer until the reader picks a theme', async () => {
      // Arrange
      const { user, theme } = renderWithOffice(<AppBar />);
      theme.switchSystem(true);
      const followed = theme.classes.has('dark');

      // Act
      await user.click(screen.getByRole('button', { name: 'Your profile' }));
      await user.click(screen.getByRole('radio', { name: 'Light' }));
      theme.switchSystem(true);

      // Assert
      expect({
        followed,
        dark: theme.classes.has('dark'),
        stored: localStorage.getItem(THEME_KEY),
        listening: theme.listening,
      }).toEqual({
        followed: true,
        dark: false,
        stored: 'light',
        listening: 0,
      });
    });

    it('paints the dark theme and marks it', async () => {
      // Arrange
      const { user, theme } = renderWithOffice(<AppBar />);

      // Act
      await user.click(screen.getByRole('button', { name: 'Your profile' }));
      await user.click(screen.getByRole('radio', { name: 'Dark' }));
      await user.click(screen.getByRole('radio', { name: 'Dark' }));

      // Assert
      expect({
        dark: theme.classes.has('dark'),
        checked: within(screen.getByRole('radiogroup', { name: 'Theme' }))
          .getAllByRole('radio')
          .map((item) => item.getAttribute('aria-checked')),
      }).toEqual({ dark: true, checked: ['false', 'true', 'false'] });
    });
  });
});
