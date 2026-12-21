import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { screen, within } from '@testing-library/react';
import { aFloor, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { DOCK_KEY } from '../../../../test/kept-keys';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { readDock } from '../../components/dock/DockState';
import { FloorWhiteboard } from './FloorWhiteboard';

const REPEAT = { instruction: 'Check the inbox', everySeconds: 600, paused: false, runs: 1 };
const PLAN = [
  { content: 'Read', status: 'completed', priority: 'medium' },
  { content: 'Fix', status: 'in_progress', priority: 'medium' },
] as const;

function renderBoard(tasks: TaskView[], onClose = vi.fn()) {
  const snapshot = aSnapshot({
    staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Rui' })],
    tasks,
  });
  return {
    onClose,
    ...renderWithOffice(<FloorWhiteboard floor={aFloor()} onClose={onClose} />, { snapshot }),
  };
}

describe('FloorWhiteboard', () => {
  afterEach(() => localStorage.clear());

  it('lays out the six columns with their counts, cards, what a task needs and the next-round countdown', () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T12:00:00.000Z'));

    // Act
    renderBoard([
      aTask({ id: 'q', status: 'queued', staffId: undefined, title: 'Queued one' }),
      aTask({ id: 'w', status: 'working', plan: PLAN, title: 'Working one' }),
      aTask({
        id: 'r',
        status: 'idle',
        title: 'Monitor one',
        repeat: { ...REPEAT, nextRunAt: '2026-12-12T12:00:31.000Z' },
      }),
      aTask({
        id: 'a',
        status: 'waiting',
        title: 'Asking one',
        pendingPermission: {
          id: 'p',
          title: 'npm test',
          options: [],
          requestedAt: '2026-12-12T11:00:00.000Z',
        },
      }),
      aTask({ id: 'f', status: 'failed', title: 'Failed one' }),
    ]);
    const board = screen.getByRole('dialog', { name: 'Whiteboard' });
    const shown = {
      hint: within(board).getByText('The floor’s tasks by where they stand').isConnected,
      queued: within(screen.getByRole('region', { name: 'Queued, 1' })).getByText('Queued one')
        .isConnected,
      working: within(screen.getByRole('region', { name: 'Working, 1' })).getByText(
        'Fix (1 of 2 done)',
      ).isConnected,
      needsYou: within(screen.getByRole('region', { name: 'Needs you, 1' })).getByText(
        'Needs you · approve npm test',
      ).isConnected,
      failed: within(screen.getByRole('region', { name: 'Failed, 1' }))
        .getAllByText(/Failed/)
        .map((each) => each.textContent),
      reviewEmpty: within(screen.getByRole('region', { name: 'Ready for review, 0' })).getByText(
        'Nothing here',
      ).isConnected,
      nextCard: within(screen.getByRole('region', { name: 'Next round, 1' })).getByText(
        'next round in 0:31',
      ).isConnected,
      unassigned: within(screen.getByRole('region', { name: 'Queued, 1' })).getByText('Unassigned')
        .isConnected,
    };
    vi.useRealTimers();

    // Assert
    expect(shown).toEqual({
      hint: true,
      queued: true,
      working: true,
      needsYou: true,
      failed: ['Failed', 'Failed one', 'Failed'],
      reviewEmpty: true,
      nextCard: true,
      unassigned: true,
    });
  });

  it('says whom a lead’s work is with: one colleague by name, several as the first and how many more', () => {
    // Act
    renderBoard([
      aTask({ id: 'one', status: 'idle', title: 'One helper' }),
      aTask({ id: 'one-a', staffId: 'staff-2', status: 'working', parentTaskId: 'one' }),
      aTask({ id: 'two', status: 'idle', title: 'Two helpers' }),
      aTask({
        id: 'two-a',
        staffId: 'staff-2',
        status: 'working',
        parentTaskId: 'two',
        createdAt: '2026-12-11T10:00:00.000Z',
      }),
      aTask({
        id: 'two-b',
        staffId: undefined,
        agentTypeId: 'tester',
        status: 'queued',
        parentTaskId: 'two',
        createdAt: '2026-12-11T10:01:00.000Z',
      }),
    ]);
    const working = screen.getByRole('region', { name: 'Working, 2' });

    // Assert
    expect({
      one: within(working).getByText('Working · with Rui').isConnected,
      two: within(working).getByText('Working · with Rui +1').isConnected,
    }).toEqual({ one: true, two: true });
  });

  it('opens a card’s lead in the People pane, and leaves an unassigned card unclickable', async () => {
    // Arrange
    const { user } = renderBoard([
      aTask({ id: 'w', status: 'working', plan: PLAN, title: 'Working one' }),
      aTask({ id: 'q', status: 'queued', staffId: undefined, title: 'Queued one' }),
    ]);
    const unassigned = within(screen.getByRole('region', { name: 'Queued, 1' })).queryByRole(
      'button',
    );

    // Act
    await user.click(screen.getByRole('button', { name: 'Open “Working one”' }));
    const dock = readDock(localStorage.getItem(DOCK_KEY));

    // Assert
    expect({ unassigned, person: dock.person, pane: dock.pane, open: dock.open }).toEqual({
      unassigned: null,
      person: 'staff-1',
      pane: 'people',
      open: true,
    });
  });

  it('closes on the close button and on Escape', async () => {
    // Arrange
    const { onClose, user } = renderBoard([]);

    // Act
    await user.click(screen.getByRole('button', { name: 'Close the whiteboard' }));
    const afterButton = onClose.mock.calls.length;
    await user.keyboard('a');
    const afterOtherKey = onClose.mock.calls.length;
    await user.keyboard('{Escape}');

    // Assert
    expect({ afterButton, afterOtherKey, afterEscape: onClose.mock.calls.length }).toEqual({
      afterButton: 1,
      afterOtherKey: 1,
      afterEscape: 2,
    });
  });
});
