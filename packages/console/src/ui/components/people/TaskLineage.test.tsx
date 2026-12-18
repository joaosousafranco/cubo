import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { screen, within } from '@testing-library/react';
import { aDeck, aMockup, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { DOCK_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { readDock } from '../dock/DockState';
import { PersonFlow, TaskDesigns, TaskLineage } from './TaskLineage';

const FRANCES = aPerson({ id: 'staff-3', name: 'Frances', agentTypeId: 'product-owner' });
const GRACE = aPerson({ id: 'staff-2', name: 'Grace', agentTypeId: 'tester' });
const LEAD = aTask({ id: 'lead', staffId: 'staff-3', title: 'RTS game', status: 'idle' });
const PART = aTask({ id: 'part', staffId: 'staff-1', title: 'Game logic', parentTaskId: 'lead' });
const TESTS = aTask({
  id: 'tests',
  staffId: 'staff-2',
  title: 'Contract tests',
  parentTaskId: 'part',
});

function renderPart(ui: React.ReactNode, tasks: readonly TaskView[] = [LEAD, PART, TESTS]) {
  return renderWithOffice(ui, {
    snapshot: aSnapshot({ staff: [aPerson(), GRACE, FRANCES], tasks }),
    route: '/floors/floor-1',
    path: '/floors/:floorId',
  });
}

/** What a line says, without the avatars, which are only pictures. */
const shown = (item: HTMLElement) =>
  Array.from(item.children)
    .filter((child) => !child.hasAttribute('aria-hidden'))
    .map((child) => child.textContent)
    .join(' ');

describe('TaskLineage', () => {
  it('shows what a part belongs to, from the task the user gave, by who has each and its short title', () => {
    // Act
    renderPart(<TaskLineage task={TESTS} />);

    // Assert
    const items = within(screen.getByRole('navigation', { name: 'Part of' })).getAllByRole(
      'listitem',
    );
    expect({
      lines: items.map((item) => shown(item)),
      links: within(screen.getByRole('navigation'))
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
      current: screen.getByRole('link', { name: 'Contract tests' }).getAttribute('aria-current'),
    }).toEqual({
      lines: [
        'Frances leads RTS game',
        'Ada has the part Game logic',
        'Grace this part Contract tests',
      ],
      links: [
        '/floors/floor-1/tasks/lead',
        '/floors/floor-1/tasks/part',
        '/floors/floor-1/tasks/tests',
      ],
      current: 'true',
    });
  });

  it('opens a task’s page from its short title', async () => {
    // Arrange
    const { user } = renderPart(<TaskLineage task={TESTS} />);

    // Act
    await user.click(screen.getByRole('link', { name: 'RTS game' }));

    // Assert
    expect(locationSpy.current).toBe('/floors/floor-1/tasks/lead');
  });

  it('names a part nobody has yet by its agent type, and shows nothing for the user’s own task', () => {
    // Act
    const { container } = renderPart(<TaskLineage task={LEAD} />);
    renderPart(<TaskLineage task={{ ...PART, staffId: undefined }} />, [
      LEAD,
      { ...PART, staffId: undefined },
    ]);

    // Assert
    expect({
      own: container.innerHTML,
      part: shown(screen.getAllByRole('listitem').at(-1)!),
    }).toEqual({ own: '', part: 'Software Engineer this part Game logic' });
  });
});

describe('PersonFlow', () => {
  it('starts collapsed, opens on its label and collapses again', async () => {
    // Arrange
    const { user } = renderPart(<PersonFlow task={PART} />);
    const flow = screen.getByRole('group', { name: 'Flow' });
    const collapsed = flow.hasAttribute('open');

    // Act
    await user.click(screen.getByText('Flow'));
    const opened = flow.hasAttribute('open');
    await user.click(screen.getByText('Flow'));

    // Assert
    expect({ collapsed, opened, closed: flow.hasAttribute('open') }).toEqual({
      collapsed: false,
      opened: true,
      closed: false,
    });
  });

  it('shows the flow of the whole work, this person’s line standing out, each line opening its task', async () => {
    // Arrange
    const { user } = renderPart(<PersonFlow task={PART} />);
    // The flow starts collapsed, so it opens before standing in for the whole conversation.
    await user.click(screen.getByText('Flow'));
    const flow = screen.getByRole('region', { name: 'Flow' });

    // Act
    const current = within(flow)
      .getAllByRole('button')
      .filter((button) => button.getAttribute('aria-current') === 'true')
      .map((button) => button.textContent);
    await user.click(within(flow).getByRole('button', { name: /RTS game/ }));

    // Assert
    expect({ current, url: locationSpy.current }).toEqual({
      current: [expect.stringContaining('Game logic')],
      url: '/floors/floor-1/tasks/lead',
    });
  });
});

describe('TaskDesigns', () => {
  it('lists the mock-ups and decks the task drew, a mock-up opening in Designs, a deck in Presentations', async () => {
    // Arrange
    const { user } = renderWithOffice(<TaskDesigns task={aTask()} />, {
      snapshot: aSnapshot({
        tasks: [aTask()],
        designs: [aMockup(), aDeck(), aDeck({ id: 'other', taskId: 'task-2' })],
      }),
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Plan' }));

    // Assert
    expect({
      listed: within(screen.getByRole('region', { name: 'Drawn for this task' }))
        .getAllByRole('button')
        .map((button) => button.textContent),
      dock: readDock(localStorage.getItem(DOCK_KEY)),
    }).toEqual({
      listed: ['Checkout', 'Plan'],
      dock: expect.objectContaining({
        open: true,
        pane: 'presentations',
        designs: ['deck-1'],
        deck: 'deck-1',
      }),
    });
  });

  it('shows nothing for a task that drew nothing', () => {
    // Act
    const { container } = renderWithOffice(<TaskDesigns task={aTask()} />);

    // Assert
    expect(container.innerHTML).toBe('');
  });
});
