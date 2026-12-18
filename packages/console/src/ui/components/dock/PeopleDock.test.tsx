import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anAgentEntry, aPerson, aSnapshot, aTask, NOW } from '../../../../test/fixtures';
import { DOCK_KEY } from '../../../../test/kept-keys';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { LATEST_ENTRIES } from '../people/PersonCard';
import { Dock } from './Dock';
import { type DockState, readDock } from './DockState';

const GRACE = aPerson({ id: 'staff-2', name: 'Grace', agentTypeId: 'tester' });
const LINUS = aPerson({ id: 'staff-3', name: 'Linus', floorId: 'floor-2' });

function renderPeople(
  dock: Partial<DockState>,
  snapshot: OfficeSnapshot = aSnapshot({ staff: [aPerson(), GRACE, LINUS] }),
  client = new FakeOfficeClient(),
) {
  localStorage.setItem(
    DOCK_KEY,
    JSON.stringify({ open: true, pane: 'people', width: 500, people: [], ...dock }),
  );
  return renderWithOffice(<Dock />, {
    client,
    snapshot,
    route: '/floors/floor-1',
    path: '/floors/:floorId',
  });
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
    expect({ tabs: tabs(), shown: screen.getByRole('article').getAttribute('aria-label') }).toEqual(
      {
        tabs: [
          ['Ada', 'false'],
          ['Grace', 'true'],
        ],
        shown: 'Grace',
      },
    );
  });

  it('shows the person whose tab is picked, and remembers it', async () => {
    // Arrange
    const { user } = renderPeople({ people: ['staff-1', 'staff-2'] });

    // Act
    await user.click(screen.getByRole('tab', { name: 'Ada' }));

    // Assert
    expect({
      shown: screen.getByRole('article').getAttribute('aria-label'),
      kept: readDock(localStorage.getItem(DOCK_KEY)),
    }).toEqual({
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
    const task = aTask({
      status: 'idle',
      needsReply: [{ text: 'Which database?', options: ['Postgres'] }],
    });

    // Act
    renderPeople({ people: ['staff-1'] }, aSnapshot({ tasks: [task] }), client);

    // Assert
    expect(await screen.findByRole('region', { name: 'Ada needs your reply' })).toBeInTheDocument();
  });

  it('picks which of someone’s open tasks to show', async () => {
    // Arrange
    const tasks = [
      aTask(),
      aTask({ id: 'task-2', title: 'Write the release notes', status: 'idle' }),
    ];
    const { user } = renderPeople({ people: ['staff-1'] }, aSnapshot({ tasks }));

    // Act
    await user.click(screen.getByRole('button', { name: /Write the release notes/ }));

    // Assert
    expect({
      current: within(screen.getByRole('navigation', { name: 'Tasks' }))
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-current')),
      shown: within(screen.getByRole('region', { name: 'On now' })).getByText(
        'Write the release notes',
      ).textContent,
    }).toEqual({ current: [null, 'true'], shown: 'Write the release notes' });
  });

  describe('closing the task someone is on', () => {
    const onNow = () => within(screen.getByRole('region', { name: 'On now' }));

    it('closes it from the side pane, which stays on the person and shows them free', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.transcripts['task-1'] = [];
      const task = aTask({ status: 'idle' });
      const { user } = renderPeople({ people: ['staff-1'] }, aSnapshot({ tasks: [task] }), client);

      // Act
      await user.click(onNow().getByRole('button', { name: 'Close task' }));
      const sent = [...client.commands];
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: aSnapshot({ tasks: [{ ...task, status: 'closed' }] }),
        }),
      );

      // Assert
      expect({
        sent,
        tabs: tabs(),
        shown: screen.getByRole('article').getAttribute('aria-label'),
        onNow: screen.queryByRole('region', { name: 'On now' }),
        free: within(screen.getByRole('article')).getByText('Free') instanceof HTMLElement,
      }).toEqual({
        sent: [{ name: 'tasks.close', input: { taskId: 'task-1' } }],
        tabs: [['Ada', 'true']],
        shown: 'Ada',
        onNow: null,
        free: true,
      });
    });

    it('asks first for a task that works in its own copy, and keeps it when the user cancels', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.transcripts['task-1'] = [];
      const copy = { taskId: 'task-1', source: '/work/api', path: '/office/copies/task-1/files' };
      const snapshot = aSnapshot({ tasks: [aTask({ status: 'stopped', copy })] });
      const { user } = renderPeople({ people: ['staff-1'] }, snapshot, client);

      // Act
      await user.click(onNow().getByRole('button', { name: 'Close task' }));
      const dialog = await screen.findByRole('dialog', { name: 'Close “Fix the VAT rounding”?' });
      const said = dialog.textContent;
      await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

      // Assert
      expect({
        said,
        sent: client.commands,
        dialog: screen.queryByRole('dialog'),
        stillOffered: onNow().getByRole('button', { name: 'Close task' }) instanceof HTMLElement,
      }).toEqual({
        said: expect.stringContaining('Its own copy of the floor folder is deleted'),
        sent: [],
        dialog: null,
        stillOffered: true,
      });
    });

    it('shows their other open task once the one picked is closed', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.transcripts['task-1'] = [];
      client.transcripts['task-2'] = [];
      const working = aTask();
      const notes = aTask({ id: 'task-2', title: 'Write the release notes', status: 'idle' });
      const { user } = renderPeople(
        { people: ['staff-1'] },
        aSnapshot({ tasks: [working, notes] }),
        client,
      );
      await user.click(screen.getByRole('button', { name: /Write the release notes/ }));

      // Act
      await user.click(onNow().getByRole('button', { name: 'Close task' }));
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: aSnapshot({ tasks: [working, { ...notes, status: 'closed' }] }),
        }),
      );

      // Assert
      expect({
        sent: client.commands,
        picker: screen.queryByRole('navigation', { name: 'Tasks' }),
        shown: onNow().getByText('Fix the VAT rounding').textContent,
        closeOffered: onNow().queryByRole('button', { name: 'Close task' }),
      }).toEqual({
        sent: [{ name: 'tasks.close', input: { taskId: 'task-2' } }],
        picker: null,
        shown: 'Fix the VAT rounding',
        closeOffered: null,
      });
    });

    it('offers it in Portuguese', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.transcripts['task-1'] = [];
      renderPeople(
        { people: ['staff-1'] },
        aSnapshot({ tasks: [aTask({ status: 'idle' })] }),
        client,
      );

      // Act
      await act(() => i18n.changeLanguage('pt-PT'));

      // Assert
      expect(
        within(screen.getByRole('region', { name: 'Agora' })).getByRole('button', {
          name: 'Fechar tarefa',
        }),
      ).toBeInTheDocument();
    });
  });
});
