import { screen, within } from '@testing-library/react';

import type { OfficeSnapshot } from '#shared/contract/OfficeSnapshot';

import { FakeOfficeClient } from '../../test/FakeOfficeClient';
import { anAgentEntry, aPerson, aSnapshot, aTask, NOW } from '../../test/fixtures';
import { renderWithOffice } from '../../test/renderWithOffice';
import { LATEST_ENTRIES } from '../people/PersonCard';
import { Dock } from './Dock';
import { DOCK_KEY, type DockState, readDock } from './DockState';

const GRACE = aPerson({ id: 'staff-2', name: 'Grace', agentTypeId: 'tester' });
const LINUS = aPerson({ id: 'staff-3', name: 'Linus', floorId: 'floor-2' });

function renderPeople(
  dock: Partial<DockState>,
  snapshot: OfficeSnapshot = aSnapshot({ staff: [aPerson(), GRACE, LINUS] }),
  client = new FakeOfficeClient(),
) {
  localStorage.setItem(DOCK_KEY, JSON.stringify({ open: true, pane: 'people', width: 500, people: [], ...dock }));
  return renderWithOffice(<Dock />, { client, snapshot, route: '/floors/floor-1', path: '/floors/:floorId' });
}

const tabs = () =>
  within(screen.getByRole('tablist', { name: 'People tabs' }))
    .getAllByRole('tab')
    .map((tab) => [tab.lastChild?.textContent, tab.getAttribute('aria-selected')]);

describe('PeopleDock', () => {
  it('says how to follow someone when it follows nobody on this floor', () => {
    // Act
    renderPeople({ people: ['staff-3', 'staff-gone'] });

    // Assert
    expect(screen.getByText(/Click someone on the floor, or hover them/)).toBeInTheDocument();
  });

  it('has a tab with the name of each person followed on this floor, showing the newest', () => {
    // Act
    renderPeople({ people: ['staff-1', 'staff-3', 'staff-2'] });

    // Assert
    expect({ tabs: tabs(), shown: screen.getByRole('article').getAttribute('aria-label') }).toEqual({
      tabs: [
        ['Ada', 'false'],
        ['Grace', 'true'],
      ],
      shown: 'Grace',
    });
  });

  it('shows the person whose tab is picked, and remembers it', async () => {
    // Arrange
    const { user } = renderPeople({ people: ['staff-1', 'staff-2'] });

    // Act
    await user.click(screen.getByRole('tab', { name: 'Ada' }));

    // Assert
    expect({ shown: screen.getByRole('article').getAttribute('aria-label'), kept: readDock(localStorage) }).toEqual({
      shown: 'Ada',
      kept: expect.objectContaining({ people: ['staff-1', 'staff-2'], person: 'staff-1' }),
    });
  });

  it('closes a person’s tab, showing the one next to it', async () => {
    // Arrange
    const { user } = renderPeople({ people: ['staff-1', 'staff-2'], person: 'staff-1' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Close Ada' }));

    // Assert
    expect(tabs()).toEqual([['Grace', 'true']]);
  });

  it('shows what the task is doing now: its latest entries, and what waits on the user', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.transcripts['task-1'] = Array.from({ length: LATEST_ENTRIES + 2 }, (_, at) =>
      anAgentEntry(`entry-${at}`, `Said ${at}`),
    );
    const task = aTask({
      status: 'waiting',
      failure: { reason: 'turn', message: 'The model is busy' },
      pendingPermission: {
        id: 'perm-1',
        title: 'Run the tests',
        detail: 'npm test',
        options: [{ id: 'allow', name: 'Allow', kind: 'allow_once' }],
        requestedAt: NOW,
      },
    });

    // Act
    renderPeople({ people: ['staff-1'] }, aSnapshot({ tasks: [task] }), client);
    const latest = screen.getByRole('region', { name: 'Latest' });
    await within(latest).findByText('Said 7');

    // Assert
    expect({
      first: within(latest).queryByText('Said 1'),
      oldestShown: within(latest).getByText('Said 2') instanceof HTMLElement,
      failed: within(latest).getByRole('alert').textContent,
      asks: within(latest).getByRole('region', { name: 'Ada asks' }) instanceof HTMLElement,
      openTask: screen.getByRole('button', { name: 'Open task' }) instanceof HTMLElement,
    }).toEqual({
      first: null,
      oldestShown: true,
      failed: expect.stringContaining('The model is busy'),
      asks: true,
      openTask: true,
    });
  });

  it('says when a task has said nothing yet, and that the person is working on it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.transcripts['task-1'] = [];

    // Act
    renderPeople({ people: ['staff-1'] }, aSnapshot({ tasks: [aTask()] }), client);

    // Assert
    expect([
      (await screen.findByText('Nothing said yet.')) instanceof HTMLElement,
      screen.getByText(/Ada is working/) instanceof HTMLElement,
    ]).toEqual([true, true]);
  });

  it('asks the user’s reply right there when the task waits on it', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.transcripts['task-1'] = [];
    const task = aTask({ status: 'idle', needsReply: [{ text: 'Which database?', options: ['Postgres'] }] });

    // Act
    renderPeople({ people: ['staff-1'] }, aSnapshot({ tasks: [task] }), client);

    // Assert
    expect(await screen.findByRole('region', { name: 'Ada needs your reply' })).toBeInTheDocument();
  });

  it('picks which of someone’s open tasks to show', async () => {
    // Arrange
    const tasks = [aTask(), aTask({ id: 'task-2', title: 'Write the release notes', status: 'idle' })];
    const { user } = renderPeople({ people: ['staff-1'] }, aSnapshot({ tasks }));

    // Act
    await user.click(screen.getByRole('button', { name: /Write the release notes/ }));

    // Assert
    expect({
      current: within(screen.getByRole('navigation', { name: 'Tasks' }))
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-current')),
      shown: within(screen.getByRole('region', { name: 'On now' })).getByText('Write the release notes').textContent,
    }).toEqual({ current: [null, 'true'], shown: 'Write the release notes' });
  });
});
