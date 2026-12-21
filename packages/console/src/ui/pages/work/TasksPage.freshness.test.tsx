import type { OfficeSnapshot, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anAgentEntry, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { TasksPage } from './TasksPage';

/**
 * The other half of the Tasks page's render budget: its list, counts, chosen task and that task's conversation read only
 * their part of the office, and must still show every change to it at once, in the right order, with nothing stale.
 */

const route = { route: '/floors/floor-1/tasks', path: '/floors/:floorId/tasks' };

const reference = aSnapshot({
  staff: [aPerson(), aPerson({ id: 'staff-2', name: 'Grace' })],
  tasks: [
    aTask({ title: 'Fix the VAT rounding', updatedAt: '2026-12-11T10:00:00.000Z' }),
    aTask({
      id: 'task-2',
      staffId: 'staff-2',
      title: 'Write the docs',
      updatedAt: '2026-12-11T09:00:00.000Z',
    }),
  ],
});

const send = (client: FakeOfficeClient, snapshot: OfficeSnapshot) =>
  act(() => client.emit({ type: 'snapshot', snapshot: structuredClone(snapshot) }));

const sendTasks = (client: FakeOfficeClient, tasks: readonly TaskView[]) =>
  act(() => client.emit({ type: 'tasks', tasks: structuredClone(tasks) }));

const taskOf = (taskId: string, change: Partial<TaskView> = {}): TaskView => ({
  ...reference.tasks.find((task) => task.id === taskId)!,
  ...change,
});

/** Each group of the list, by its name, with the titles of its tasks in the order shown. */
const listed = () =>
  Object.fromEntries(
    screen
      .queryAllByRole('region')
      .filter(
        (region) => region.querySelector('h3') && region.getAttribute('aria-label') !== 'Task',
      )
      .map((region) => [
        region.getAttribute('aria-label'),
        Array.from(region.querySelectorAll('button > span > span.font-medium')).map(
          (title) => title.textContent,
        ),
      ]),
  );

/** The count each filter shows, by the filter's name. */
const counts = () =>
  Object.fromEntries(
    within(screen.getByRole('radiogroup', { name: 'Show' }))
      .getAllByRole('radio')
      .map((radio) => [radio.firstChild?.textContent, radio.lastChild?.textContent]),
  );

const detail = () => screen.getByRole('region', { name: 'Task' });
const detailTitle = () => detail().querySelector('h3')?.textContent;

async function openConversation(user: ReturnType<typeof renderWithOffice>['user']) {
  await user.click(within(detail()).getByRole('radio', { name: 'Conversation' }));
}

describe('TasksPage freshness', () => {
  describe('the list', () => {
    it('lists a new task from a tasks event in its group, newest first, and counts it', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, { ...route, snapshot: reference });

      // Act
      sendTasks(client, [
        aTask({ id: 'task-3', title: 'Ship it', updatedAt: '2026-12-11T11:00:00.000Z' }),
      ]);

      // Assert
      expect({ listed: listed(), counts: counts() }).toEqual({
        listed: { Working: ['Ship it', 'Fix the VAT rounding', 'Write the docs'] },
        counts: { All: '3', Open: '3', Closed: '0' },
      });
    });

    it('moves a task to the group of its new state', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, { ...route, snapshot: reference });

      // Act
      sendTasks(client, [taskOf('task-2', { status: 'waiting' })]);

      // Assert
      expect(listed()).toEqual({
        'Needs you': ['Write the docs'],
        Working: ['Fix the VAT rounding'],
      });
    });

    it('takes a closed task off the open list and counts it as closed', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, { ...route, snapshot: reference });

      // Act
      sendTasks(client, [
        taskOf('task-1', { status: 'closed', closedAt: '2026-12-11T12:00:00.000Z' }),
      ]);

      // Assert
      expect({ listed: listed(), counts: counts() }).toEqual({
        listed: { Working: ['Write the docs'] },
        counts: { All: '2', Open: '1', Closed: '1' },
      });
    });

    it('shows a task’s new title in its row', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, { ...route, snapshot: reference });

      // Act
      sendTasks(client, [taskOf('task-2', { title: 'Write the guide' })]);

      // Assert
      expect(listed()).toEqual({ Working: ['Fix the VAT rounding', 'Write the guide'] });
    });

    it('leaves no row of a task deleted from the office, and counts it no more', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, { ...route, snapshot: reference });

      // Act
      send(client, { ...reference, tasks: [reference.tasks[1]!] });

      // Assert
      expect({ listed: listed(), counts: counts() }).toEqual({
        listed: { Working: ['Write the docs'] },
        counts: { All: '1', Open: '1', Closed: '0' },
      });
    });

    it('puts a task that was just updated at the top, in the order of the last update', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, { ...route, snapshot: reference });

      // Act
      sendTasks(client, [taskOf('task-2', { updatedAt: '2026-12-11T11:00:00.000Z' })]);

      // Assert
      expect(listed()).toEqual({ Working: ['Write the docs', 'Fix the VAT rounding'] });
    });

    it('keeps the order of the last update when a snapshot sends the tasks in another order', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, { ...route, snapshot: reference });

      // Act
      send(client, { ...reference, tasks: [...reference.tasks].reverse() });

      // Assert
      expect(listed()).toEqual({ Working: ['Fix the VAT rounding', 'Write the docs'] });
    });

    it('shows the new worker’s name in a row when the person is renamed', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, { ...route, snapshot: reference });

      // Act
      send(client, {
        ...reference,
        staff: reference.staff.map((person) =>
          person.id === 'staff-2' ? { ...person, name: 'Grace H.' } : person,
        ),
      });

      // Assert
      expect(screen.getByRole('button', { name: /Write the docs/ }).textContent).toContain(
        'Grace H.',
      );
    });
  });

  describe('the chosen task', () => {
    it('shows the chosen task’s new title and state at once', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: reference,
      });

      // Act
      sendTasks(client, [taskOf('task-1', { title: 'Round VAT up', status: 'waiting' })]);

      // Assert
      expect({
        title: detailTitle(),
        state: within(detail()).queryAllByText('Needs you').length > 0,
      }).toEqual({ title: 'Round VAT up', state: true });
    });

    it('asks to choose a task when the chosen one is deleted, keeping none of it', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: reference,
      });

      // Act
      send(client, { ...reference, tasks: [reference.tasks[1]!] });

      // Assert
      expect({
        pick: within(detail()).queryByText('Choose a task to see its conversation.') !== null,
        stale: within(detail()).queryByText('Fix the VAT rounding'),
      }).toEqual({ pick: true, stale: null });
    });

    it('shows the other task’s title and conversation at once when another task is chosen', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.transcripts['task-1'] = [anAgentEntry('entry-1', 'Rounding is off by a cent.')];
      client.transcripts['task-2'] = [anAgentEntry('entry-2', 'The guide has three parts.')];
      const { user } = renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: reference,
        client,
      });
      await openConversation(user);
      await screen.findByText('Rounding is off by a cent.');

      // Act
      await user.click(screen.getByRole('button', { name: /Write the docs/ }));
      const title = detailTitle();
      await openConversation(user);

      // Assert
      expect({
        title,
        said: await within(detail()).findByText('The guide has three parts.'),
        stale: within(detail()).queryByText('Rounding is off by a cent.'),
      }).toEqual({ title: 'Write the docs', said: expect.any(HTMLElement), stale: null });
    });
  });

  describe('the task panel’s conversation', () => {
    async function renderConversation() {
      const client = new FakeOfficeClient();
      client.transcripts['task-1'] = [anAgentEntry('entry-1', 'Looking at the cart.')];
      const rendered = renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-1',
        snapshot: reference,
        client,
      });
      await openConversation(rendered.user);
      await screen.findByText('Looking at the cart.');
      return rendered;
    }

    const said = () =>
      Array.from(detail().querySelectorAll('[aria-live="polite"] p'))
        .map((line) => line.textContent)
        .filter(
          (text) =>
            text === 'Looking at the cart.' ||
            text?.startsWith('Found') ||
            text?.startsWith('Fixed'),
        );

    it('adds a new entry from a transcript event after the ones before', async () => {
      // Arrange
      const { client } = await renderConversation();

      // Act
      act(() =>
        client.emit({
          type: 'transcript',
          taskId: 'task-1',
          entries: [anAgentEntry('entry-2', 'Found the rounding.')],
        }),
      );

      // Assert
      expect(said()).toEqual(['Looking at the cart.', 'Found the rounding.']);
    });

    it('shows an entry’s new text when the same entry changes', async () => {
      // Arrange
      const { client } = await renderConversation();

      // Act
      act(() =>
        client.emit({
          type: 'transcript',
          taskId: 'task-1',
          entries: [anAgentEntry('entry-1', 'Found it in the cart total.')],
        }),
      );

      // Assert
      expect(said()).toEqual(['Found it in the cart total.']);
    });

    it('keeps none of the entries a rewind replaced', async () => {
      // Arrange
      const { client } = await renderConversation();
      act(() =>
        client.emit({
          type: 'transcript',
          taskId: 'task-1',
          entries: [anAgentEntry('entry-2', 'Found the rounding.')],
        }),
      );

      // Act
      act(() =>
        client.emit({
          type: 'transcript',
          taskId: 'task-1',
          entries: [anAgentEntry('entry-9', 'Fixed it another way.')],
          replace: true,
        }),
      );

      // Assert
      expect(said()).toEqual(['Fixed it another way.']);
    });

    it('takes no entry of another task into the chosen task’s conversation', async () => {
      // Arrange
      const { client } = await renderConversation();

      // Act
      act(() =>
        client.emit({
          type: 'transcript',
          taskId: 'task-2',
          entries: [anAgentEntry('entry-7', 'Found the docs.')],
        }),
      );

      // Assert
      expect(said()).toEqual(['Looking at the cart.']);
    });
  });

  describe('after a reconnect', () => {
    it('leaves the list, the counts and the chosen task right when the full snapshot brings several changes at once', () => {
      // Arrange
      const { client } = renderWithOffice(<TasksPage />, {
        ...route,
        route: '/floors/floor-1/tasks?selected=task-2',
        snapshot: reference,
      });

      // Act
      act(() => client.status('offline'));
      act(() => client.status('online'));
      send(client, {
        ...reference,
        tasks: [
          aTask({ status: 'closed', closedAt: '2026-12-11T12:00:00.000Z' }),
          aTask({
            id: 'task-2',
            staffId: 'staff-2',
            title: 'Write the guide',
            status: 'waiting',
            updatedAt: '2026-12-11T12:00:00.000Z',
          }),
          aTask({ id: 'task-3', title: 'Ship it', updatedAt: '2026-12-11T11:00:00.000Z' }),
        ],
      });

      // Assert
      expect({ listed: listed(), counts: counts(), title: detailTitle() }).toEqual({
        listed: { 'Needs you': ['Write the guide'], Working: ['Ship it'] },
        counts: { All: '3', Open: '2', Closed: '1' },
        title: 'Write the guide',
      });
    });
  });
});
