import { act, screen, within } from '@testing-library/react';

import type { AppView, TaskView } from '#shared/contract/OfficeSnapshot';

import { aFloor, anApp, aPerson, aSnapshot, aStateMark, aTask } from '../../../test/fixtures';
import { renderWithOffice } from '../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { FloorWall } from './FloorWall';

const WALL_KEY = 'cubo.floorWall';
const PLAN = [
  { content: 'Read', status: 'completed', priority: 'medium' },
  { content: 'Fix', status: 'in_progress', priority: 'medium' },
] as const;

function renderWall(tasks: TaskView[], apps: AppView[] = []) {
  const snapshot = aSnapshot({ staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui' })], tasks, apps });
  return renderWithOffice(<FloorWall floor={aFloor()} />, { snapshot });
}

describe('FloorWall', () => {
  afterEach(() => {
    localStorage.clear();
    void i18n.changeLanguage('en');
  });

  it('lists the hand-overs and who works together', () => {
    // Act
    renderWall([
      aTask({ status: 'working', plan: PLAN }),
      aTask({ id: 'sub', staffId: 'staff-2', parentTaskId: 'task-1', status: 'working', title: 'Test it' }),
    ]);

    // Assert
    const wall = screen.getByRole('region', { name: 'The wall' });
    expect({
      handoff: within(wall).getByText('Ada hands “Test it” to Rui').isConnected,
      huddle: within(wall).getByText('At the table: Ada, Rui, on “Fix the VAT rounding”').isConnected,
    }).toEqual({ handoff: true, huddle: true });
  });

  it('shows each app of the floor as a screen with its state, opening its screen', async () => {
    // Arrange
    const snapshot = aSnapshot({
      apps: [
        anApp({ stateMark: aStateMark('v2: 3 changes'), grants: { ...anApp().grants, page: false } }),
        anApp({ id: 'app-2', title: 'Board' }),
        anApp({ id: 'app-3', title: 'Elsewhere', floorId: 'floor-2' }),
      ],
    });
    const { user } = renderWithOffice(<FloorWall floor={aFloor()} />, { snapshot });
    const screens = screen.getByRole('region', { name: 'Screens' });

    // Act
    const shown = within(screens)
      .getAllByRole('button')
      .map((button) => button.textContent);
    await user.click(within(screens).getByRole('button', { name: 'Open Release notes' }));

    // Assert
    expect({ shown, dialog: screen.getByRole('dialog', { name: 'Release notes' }).isConnected }).toEqual({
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
      cues: 16,
      signs: [
        'Working',
        'Needs you',
        'Done, to review',
        'Failed',
        'Queued or stopped',
        'No task',
        'typing',
        'reading',
        'running a command',
        'in a browser',
      ],
    });
  });

  it('names every sign state in Portuguese as it always has', async () => {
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
        .slice(0, 6)
        .map((item) => item.textContent),
    ).toEqual(['A trabalhar', 'Precisa de si', 'Concluído, para rever', 'Falhou', 'Na fila ou parado', 'Sem tarefa']);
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

  it('shows only the legend when nothing is going on, with no way to collapse it', () => {
    // Act
    renderWall([]);

    // Assert
    expect({
      wall: screen.getByRole('region', { name: 'The wall' }).isConnected,
      legend: screen.getByRole('button', { name: 'Legend' }).isConnected,
      toggle: screen.queryByRole('button', { name: 'Hide the wall' }),
    }).toEqual({ wall: true, legend: true, toggle: null });
  });
});
