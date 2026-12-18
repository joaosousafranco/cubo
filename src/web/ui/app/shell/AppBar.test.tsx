import { screen, within } from '@testing-library/react';

import { aSnapshot, aTask } from '../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../test/renderWithOffice';
import i18n, { currentLanguage } from '../../i18n/i18n';
import { THEME_KEY } from '../../theme/Theme';
import { AppBar } from './AppBar';

describe('AppBar', () => {
  afterEach(() => {
    localStorage.clear();
    void i18n.changeLanguage('en');
  });

  it('links the floor’s pages and the library, and keeps the office’s setup under More', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, { route: '/floors/floor-1', path: '/floors/:floorId' });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const links = within(nav)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));

    // Act
    await user.click(within(nav).getByRole('button', { name: 'More' }));
    const more = screen.getAllByRole('menuitem').map((item) => item.textContent);
    await user.click(screen.getByRole('menuitem', { name: 'Harnesses' }));
    const current = within(nav).getByRole('button', { name: 'More' }).className.includes('bg-accent');

    // Assert
    expect({ links, more, url: locationSpy.current, current }).toEqual({
      links: ['/floors/floor-1', '/floors/floor-1/tasks', '/review', '/floors/floor-1/files', '/library'],
      more: ['Harnesses', 'Usage'],
      url: '/harnesses',
      current: true,
    });
  });

  it('starts a task on the floor open', async () => {
    // Arrange
    const { user } = renderWithOffice(<AppBar />, { route: '/floors/floor-1', path: '/floors/:floorId' });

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
    renderWithOffice(<AppBar />, { route: '/floors/floor-1/tasks/task-1', path: '/floors/:floorId/tasks/:taskId' });

    // Assert
    expect(screen.getByRole('link', { name: 'Tasks' }).getAttribute('aria-current')).toBe('page');
  });

  it('leaves the floor pages out when there are no floors', () => {
    // Act
    renderWithOffice(<AppBar />, { snapshot: aSnapshot({ floors: [] }) });

    // Assert
    expect(screen.queryByRole('link', { name: 'Office' })).not.toBeInTheDocument();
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
    renderWithOffice(<AppBar />, { snapshot: { ...snapshot, settings: { ...snapshot.settings, maxWorking: 2 } } });

    // Assert
    expect(screen.getByTitle('Connected · People working at once: 2 of the 2 allowed')).toHaveTextContent(
      '2 of 2 working',
    );
  });

  it('says how many tasks the office is still starting', async () => {
    // Arrange
    const { client, store } = renderWithOffice(<AppBar />);
    client.hold('starts');

    // Act
    void store.startTask({ floorId: 'floor-1', prompt: 'One', target: { kind: 'auto' } });
    void store.startTask({ floorId: 'floor-1', prompt: 'Two', target: { kind: 'auto' } });

    // Assert
    expect(await screen.findByText('Starting 2 tasks…')).toBeInTheDocument();
  });

  it('badges the Review link with how many packets wait', () => {
    // Act
    renderWithOffice(<AppBar />, {
      route: '/floors/floor-1',
      path: '/floors/:floorId',
      snapshot: aSnapshot({
        tasks: [aTask({ status: 'idle', review: { since: '2026-12-11T09:00:00.000Z', summary: 'Done', checks: [] } })],
      }),
    });

    // Assert
    expect(screen.getByRole('link', { name: 'Review' })).toHaveTextContent('Review1');
  });

  it('counts the decisions waiting on the bell', () => {
    // Act
    renderWithOffice(<AppBar />, {
      snapshot: aSnapshot({ tasks: [aTask({ status: 'working' }), aTask({ id: 'task-2', status: 'failed' })] }),
    });

    // Assert
    expect(screen.getByRole('button', { name: 'Attention: 1 decision waiting' })).toHaveTextContent('1');
  });

  it('shows whether the office is connected on the slots meter, with no dot of its own', async () => {
    // Arrange
    const { client } = renderWithOffice(<AppBar />);
    const online = screen.getByRole('button', { name: /^Connected/ });
    const dot = online.querySelector('[data-connection]')?.getAttribute('data-connection');

    // Act
    client.status('offline');

    // Assert
    const offline = await screen.findByRole('button', { name: /^Reconnecting to the office…/ });
    expect({
      dot,
      title: offline.title,
      after: offline.querySelector('[data-connection]')?.getAttribute('data-connection'),
      status: screen.queryByRole('status'),
    }).toEqual({
      dot: 'online',
      title: 'Reconnecting to the office… · People working at once: 0 of the 3 allowed',
      after: 'offline',
      status: null,
    });
  });

  it('leaves the search, the slots and the settings to the menu on phones, and keeps the rest in the bar', () => {
    // Act
    renderWithOffice(<AppBar />, { route: '/floors/floor-1', path: '/floors/:floorId' });

    // Assert
    const phone = (name: RegExp) => screen.getByRole('button', { name }).className.split(' ').includes('max-sm:hidden');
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
        stored: theme.values.get(THEME_KEY),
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
