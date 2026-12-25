import { act, fireEvent, screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';

import { aFloor, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { RAIL_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { Elevator } from './Elevator';

describe('Elevator', () => {
  const route = { route: '/floors/floor-1', path: '/floors/:floorId' };
  const snapshot = aSnapshot({
    floors: [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })],
    staff: [aPerson(), aPerson({ id: 'staff-9', name: 'Grace', floorId: 'floor-2' })],
    tasks: [
      aTask({ status: 'working' }),
      aTask({ id: 'task-2', status: 'working' }),
      aTask({ id: 'task-3', status: 'waiting' }),
      aTask({ id: 'task-4', status: 'queued' }),
    ],
  });

  it('lists the floors top floor first and marks the current one', () => {
    // Act
    renderWithOffice(<Elevator />, { ...route, snapshot });

    // Assert
    const floors = within(screen.getByRole('list')).getAllByRole('link');
    expect(floors.map((floor) => [floor.textContent, floor.getAttribute('aria-current')])).toEqual([
      ['2billing', null],
      ['1orders-api2 working1 needs you1 queued', 'page'],
    ]);
  });

  it('counts no one without work, since people leave once their tasks close, in Portuguese too', async () => {
    // Arrange
    renderWithOffice(<Elevator />, { ...route, snapshot });

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));

    // Assert
    expect({
      working: screen.getByText('2 a trabalhar'),
      withoutWork: screen.queryByText(/sem trabalho/),
    }).toEqual({ working: expect.anything(), withoutWork: null });
  });

  it('writes its title and the floor counts in the rail text at 80%, the strength that reads on the rail', () => {
    // Act
    renderWithOffice(<Elevator />, { ...route, snapshot });

    // Assert
    const rail = screen.getByRole('complementary', { name: 'Floors' });
    expect({
      title: within(rail)
        .getByRole('heading', { name: 'Floors' })
        .classList.contains('text-rail-foreground/80'),
      counts: screen
        .getByText('2 working')
        .parentElement?.classList.contains('text-rail-foreground/80'),
      faint: rail.querySelectorAll('[class*="text-rail-foreground/60"]').length,
    }).toEqual({ title: true, counts: true, faint: 0 });
  });

  it('writes "N need(s) you" on the current floor in the floor name\'s ink behind an amber dot, and in amber on the others only in dark', () => {
    // Arrange
    const waitingOnBoth = aSnapshot({
      ...snapshot,
      tasks: [
        ...snapshot.tasks,
        aTask({ id: 'task-5', floorId: 'floor-2', staffId: 'staff-9', status: 'waiting' }),
      ],
    });

    // Act
    renderWithOffice(<Elevator />, { ...route, snapshot: waitingOnBoth });

    // Assert
    const rail = screen.getByRole('complementary', { name: 'Floors' });
    const row = (name: string) =>
      within(rail)
        .getAllByRole('link')
        .find((link) => link.textContent?.includes(name));
    const current = within(row('orders-api') ?? rail).getByText('1 needs you');
    const other = within(row('billing') ?? rail).getByText('1 needs you');
    const look = (count: HTMLElement | undefined) => ({
      classes: count?.className,
      dot: count?.querySelector('[aria-hidden="true"]')?.classList.contains('bg-warning'),
    });
    expect({ current: look(current), other: look(other) }).toEqual({
      current: { classes: expect.stringContaining('text-rail-foreground'), dot: true },
      other: { classes: expect.stringContaining('dark:text-warning'), dot: true },
    });
    expect(current?.className).not.toContain('text-warning');
    expect(other?.className.split(' ')).not.toContain('text-warning');
  });

  it('goes to a floor', async () => {
    // Arrange
    const { user } = renderWithOffice(<Elevator />, { ...route, snapshot });

    // Act
    await user.click(screen.getByRole('link', { name: /billing/ }));

    // Assert
    expect(locationSpy.current).toBe('/floors/floor-2');
  });

  it('adds a floor', async () => {
    // Arrange
    const { user } = renderWithOffice(<Elevator />, { ...route, snapshot });

    // Act
    await user.click(screen.getByRole('button', { name: 'Add floor' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'Add a floor' })).toBeInTheDocument();
  });

  it('renames a floor from its menu', async () => {
    // Arrange
    const { user } = renderWithOffice(<Elevator />, { ...route, snapshot });

    // Act
    await user.click(screen.getByRole('button', { name: 'Floor options: billing' }));
    await user.click(screen.getByRole('menuitem', { name: 'Rename floor' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'Rename floor' })).toHaveTextContent(
      'Floor name',
    );
    expect(screen.getByRole('textbox', { name: 'Floor name' })).toHaveValue('billing');
  });

  it('opens a floor’s settings from its menu', async () => {
    // Arrange
    const { user } = renderWithOffice(<Elevator />, { ...route, snapshot });

    // Act
    await user.click(screen.getByRole('button', { name: 'Floor options: billing' }));
    await user.click(screen.getByRole('menuitem', { name: 'Floor settings' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'billing settings' })).toBeInTheDocument();
  });

  it('closes a floor from its menu', async () => {
    // Arrange
    const { user } = renderWithOffice(<Elevator />, { ...route, snapshot });

    // Act
    await user.click(screen.getByRole('button', { name: 'Floor options: orders-api' }));
    await user.click(screen.getByRole('menuitem', { name: 'Close floor' }));

    // Assert
    expect(await screen.findByRole('dialog', { name: 'Close orders-api?' })).toBeInTheDocument();
  });

  describe('moving floors', () => {
    const moves = (client: FakeOfficeClient) =>
      client.commands
        .filter((command) => command.name === 'floors.move')
        .map((command) => command.input);

    it('moves a floor up or down from its menu, as far as the lift goes', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      const { user } = renderWithOffice(<Elevator />, { ...route, snapshot, client });
      const open = async (name: string) =>
        user.click(screen.getByRole('button', { name: `Floor options: ${name}` }));
      const disabled = (name: string) =>
        screen.getByRole('menuitem', { name }).getAttribute('aria-disabled');

      // Act
      await open('billing');
      const topUp = disabled('Move up');
      await user.click(screen.getByRole('menuitem', { name: 'Move down' }));
      await open('orders-api');
      const groundDown = disabled('Move down');
      await user.click(screen.getByRole('menuitem', { name: 'Move up' }));

      // Assert
      expect({ topUp, groundDown, moves: moves(client) }).toEqual({
        topUp: 'true',
        groundDown: 'true',
        moves: [
          { floorId: 'floor-2', to: 0 },
          { floorId: 'floor-1', to: 1 },
        ],
      });
    });

    it('moves the floor in focus with Alt and the arrows, within the lift', () => {
      // Arrange
      const client = new FakeOfficeClient();
      renderWithOffice(<Elevator />, { ...route, snapshot, client });
      const ground = screen.getByRole('link', { name: /orders-api/ });

      // Act
      fireEvent.keyDown(ground, { key: 'ArrowUp' });
      fireEvent.keyDown(ground, { key: 'ArrowDown', altKey: true });
      fireEvent.keyDown(ground, { key: 'Enter', altKey: true });
      fireEvent.keyDown(screen.getByRole('link', { name: /billing/ }), {
        key: 'ArrowUp',
        altKey: true,
      });
      fireEvent.keyDown(ground, { key: 'ArrowUp', altKey: true });

      // Assert
      expect(moves(client)).toEqual([{ floorId: 'floor-1', to: 1 }]);
    });

    it('moves a floor dropped on another to its level', () => {
      // Arrange
      const client = new FakeOfficeClient();
      renderWithOffice(<Elevator />, { ...route, snapshot, client });
      const [top, ground] = within(
        screen.getByRole('complementary', { name: 'Floors' }),
      ).getAllByRole('listitem');
      const carried: string[] = [];

      // Act
      fireEvent.dragStart(top!, {
        dataTransfer: { setData: (_kind: string, id: string) => carried.push(id) },
      });
      const over = fireEvent.dragOver(ground!);
      fireEvent.drop(ground!, { dataTransfer: { getData: () => '' } });
      fireEvent.drop(top!, { dataTransfer: { getData: () => 'floor-2' } });
      fireEvent.drop(ground!, { dataTransfer: { getData: () => carried[0] } });

      // Assert
      expect({ carried, over, moves: moves(client) }).toEqual({
        carried: ['floor-2'],
        over: false,
        moves: [{ floorId: 'floor-2', to: 0 }],
      });
    });
  });

  it('shows the floor folder on hover', async () => {
    // Arrange
    const { user } = renderWithOffice(<Elevator />, { ...route, snapshot });

    // Act
    await user.hover(screen.getByRole('link', { name: /billing/ }));

    // Assert
    expect(await screen.findByRole('tooltip')).toHaveTextContent('/work/billing');
  });

  describe('collapsing', () => {
    afterEach(() => localStorage.clear());

    it('folds to the floor numbers, says which floor waits on the user, and remembers it', async () => {
      // Arrange
      const { user, unmount } = renderWithOffice(<Elevator collapsible />, { ...route, snapshot });

      // Act
      await user.click(screen.getByRole('button', { name: 'Collapse the floors' }));
      unmount();
      renderWithOffice(<Elevator collapsible />, { ...route, snapshot });

      // Assert
      const floors = within(screen.getByRole('list')).getAllByRole('link');
      expect({
        floors: floors.map((floor) => floor.getAttribute('aria-label')),
        waiting: floors.map((floor) => floor.querySelector('.bg-warning') !== null),
        menus: screen.queryAllByRole('button', { name: /Floor options/ }).length,
        expand: screen
          .getByRole('button', { name: 'Expand the floors' })
          .getAttribute('aria-expanded'),
      }).toEqual({
        floors: ['billing', 'orders-api'],
        waiting: [false, true],
        menus: 0,
        expand: 'false',
      });
    });

    it('names the floor on hover once folded, and unfolds again', async () => {
      // Arrange
      localStorage.setItem(RAIL_KEY, 'collapsed');
      const { user } = renderWithOffice(<Elevator collapsible />, { ...route, snapshot });
      await user.hover(screen.getByRole('link', { name: 'billing' }));
      const tooltip = (await screen.findByRole('tooltip')).textContent;

      // Act
      await user.click(screen.getByRole('button', { name: 'Expand the floors' }));

      // Assert
      expect({
        tooltip,
        stored: localStorage.getItem(RAIL_KEY),
        menus: screen.getAllByRole('button', { name: /Floor options/ }).length,
      }).toEqual({ tooltip: 'billing', stored: 'expanded', menus: 2 });
    });

    it('shows whole where it cannot fold, in the menu', () => {
      // Arrange
      localStorage.setItem(RAIL_KEY, 'collapsed');

      // Act
      renderWithOffice(<Elevator />, { ...route, snapshot });

      // Assert
      expect({
        toggle: screen.queryByRole('button', { name: /floors$/ }),
        menus: screen.getAllByRole('button', { name: /Floor options/ }).length,
      }).toEqual({ toggle: null, menus: 2 });
    });
  });

  describe('Docs', () => {
    it('is pinned below the floors, links to /docs and is current there', () => {
      // Act
      renderWithOffice(<Elevator />, { route: '/docs', path: '/docs', snapshot });

      // Assert
      const rail = screen.getByRole('complementary', { name: 'Floors' });
      const docs = within(rail).getByRole('link', { name: 'Docs' });
      expect({
        href: docs.getAttribute('href'),
        current: docs.getAttribute('aria-current'),
        below: Boolean(
          screen.getByRole('list').compareDocumentPosition(docs) & Node.DOCUMENT_POSITION_FOLLOWING,
        ),
        pinned: docs.parentElement?.classList.contains('mt-auto'),
        highlighted: docs.classList.contains('bg-rail-foreground/12'),
      }).toEqual({ href: '/docs', current: 'page', below: true, pinned: true, highlighted: true });
    });

    it('is not current on another page, and is written in Portuguese', async () => {
      // Arrange
      renderWithOffice(<Elevator />, { ...route, snapshot });

      // Act
      await act(() => i18n.changeLanguage('pt-PT'));

      // Assert
      expect(screen.getByRole('link', { name: 'Documentação' }).getAttribute('aria-current')).toBe(
        null,
      );
    });

    it('shows only its icon once folded, named by its label and a tooltip', async () => {
      // Arrange
      localStorage.setItem(RAIL_KEY, 'collapsed');
      const { user } = renderWithOffice(<Elevator collapsible />, { ...route, snapshot });
      const docs = screen.getByRole('link', { name: 'Docs' });

      // Act
      await user.hover(docs);

      // Assert
      expect({
        label: docs.querySelector('span')?.classList.contains('hidden'),
        tooltip: (await screen.findByRole('tooltip')).textContent,
      }).toEqual({ label: true, tooltip: 'Docs' });
    });
  });
});
