import type { OfficeSnapshot, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen, within } from '@testing-library/react';
import { useNavigate } from 'react-router-dom';
import type { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aPerson, aSnapshot, aTask } from '../../../../test/fixtures';
import { DOCK_KEY } from '../../../../test/kept-keys';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { Dock } from '../../components/dock/Dock';
import { HOVER_DELAY_MS } from '../../components/people/PersonHover';
import i18n from '../../i18n/i18n';
import { FloorPage } from './FloorPage';

/**
 * The other half of the render budget: each view of the floor reads only its part of the office, and must still show
 * every change to that part at once, with no stale person, task or order left behind.
 */

const route = { route: '/floors/floor-1', path: '/floors/:floorId' };
const LOOK_KEY = 'cubo.floorLook';
const WALL = ['Wall clock', 'Open the whiteboard', 'Hire'];

const reference = aSnapshot({
  floors: [
    aFloor({
      departments: [
        { id: 'dep-1', name: 'Engineering', color: 'violet' },
        { id: 'dep-2', name: 'Quality', color: 'emerald' },
      ],
    }),
    aFloor({
      id: 'floor-2',
      name: 'billing-api',
      path: '/work/billing-api',
      departments: [{ id: 'dep-3', name: 'Billing', color: 'amber' }],
    }),
  ],
  staff: [
    aPerson({ tokensToday: 1_000 }),
    aPerson({ id: 'staff-2', name: 'Grace' }),
    aPerson({ id: 'staff-3', name: 'Linus', departmentId: 'dep-2' }),
    aPerson({ id: 'staff-9', name: 'Hedy', floorId: 'floor-2', departmentId: 'dep-3' }),
  ],
  tasks: [
    aTask({ title: 'Fix the VAT rounding' }),
    aTask({ id: 'task-2', staffId: 'staff-2', title: 'Write the docs' }),
    aTask({ id: 'task-3', staffId: 'staff-3', title: 'Test the cart' }),
    aTask({ id: 'task-9', floorId: 'floor-2', staffId: 'staff-9', title: 'Send the invoices' }),
  ],
});

/** A snapshot as the server sends it: every object new, as JSON makes it. */
const send = (client: FakeOfficeClient, snapshot: OfficeSnapshot) =>
  act(() => client.emit({ type: 'snapshot', snapshot: structuredClone(snapshot) }));

const sendTasks = (client: FakeOfficeClient, tasks: readonly TaskView[]) =>
  act(() => client.emit({ type: 'tasks', tasks: structuredClone(tasks) }));

const changeTask = (
  snapshot: OfficeSnapshot,
  taskId: string,
  change: Partial<TaskView>,
): OfficeSnapshot => ({
  ...snapshot,
  tasks: snapshot.tasks.map((task) => (task.id === taskId ? { ...task, ...change } : task)),
});

const taskOf = (taskId: string, change: Partial<TaskView> = {}): TaskView => ({
  ...reference.tasks.find((task) => task.id === taskId)!,
  ...change,
});

/** The people the scene draws, by the name a screen reader hears: who they are and how they are doing. */
const scenePeople = (floorName = 'orders-api') =>
  Array.from(
    screen
      .getByRole('group', { name: `The office on ${floorName}` })
      .querySelectorAll('[role="button"]'),
  )
    .map((button) => button.getAttribute('aria-label') ?? '')
    .filter((label) => !WALL.includes(label) && !label.startsWith('Lounge'));

const bubbles = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('[data-bubble]')).map((bubble) => [
    bubble.getAttribute('data-bubble'),
    bubble.textContent,
  ]);

const cards = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('[data-card]')).map((card) => card.textContent);

/** How many cards each column of the board's whiteboard card counts, by the column's name. */
const lanes = () =>
  Object.fromEntries(
    within(screen.getByRole('button', { name: /^Open the whiteboard/ }))
      .getAllByRole('listitem')
      .map((lane) => [
        lane.querySelector('[data-lane-label]')?.textContent,
        lane.firstChild?.nextSibling?.textContent,
      ]),
  );

/** The people each section of the board lists, by the section's name. */
const boardSections = () =>
  Object.fromEntries(
    ['Engineering', 'Quality'].map((name) => [
      name,
      within(screen.getByRole('region', { name }))
        .queryAllByRole('listitem')
        .map((item) => item.querySelector('button')?.textContent ?? ''),
    ]),
  );

/** Lets the test move the app to another address, as a link in the shell does. */
const navigation: { go: (to: string) => void } = { go: () => {} };
function Navigator() {
  const navigate = useNavigate();
  navigation.go = (to) => navigate(to);
  return null;
}

function renderDock(snapshot: OfficeSnapshot, people: readonly string[]) {
  localStorage.setItem(
    DOCK_KEY,
    JSON.stringify({ open: true, pane: 'people', width: 500, people, designs: [] }),
  );
  return renderWithOffice(<Dock />, { ...route, snapshot });
}

const onNow = () => screen.getByRole('region', { name: 'On now' });

describe('FloorPage freshness', () => {
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  describe('the scene', () => {
    it('shows a person’s new state when a snapshot changes their task', () => {
      // Arrange
      const { client } = renderWithOffice(<FloorPage />, { ...route, snapshot: reference });

      // Act
      send(client, changeTask(reference, 'task-2', { status: 'waiting' }));

      // Assert
      expect(scenePeople()).toEqual([
        'Ada, Working',
        'Grace, Needs you, a question',
        'Linus, Working',
      ]);
    });

    it('shows a person’s new state when a tasks event changes their task', () => {
      // Arrange
      const { client } = renderWithOffice(<FloorPage />, { ...route, snapshot: reference });

      // Act
      sendTasks(client, [taskOf('task-3', { status: 'failed' })]);

      // Assert
      expect(scenePeople()).toEqual(['Ada, Working', 'Grace, Working', 'Linus, Failed']);
    });

    it('changes a bubble when a tasks event changes what the person is doing', () => {
      // Arrange
      const { client, container } = renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: reference,
      });

      // Act
      sendTasks(client, [taskOf('task-1', { doing: 'typing', operation: 'Edit `src/cart.ts`' })]);

      // Assert
      expect(bubbles(container)).toEqual([
        ['work', 'Edit src/cart.ts'],
        ['work', 'thinking…'],
        ['work', 'thinking…'],
      ]);
    });

    it.each([
      ['en', 'monitoring…'],
      ['pt-PT', 'a monitorizar…'],
    ])(
      'words a watching director’s desk as monitoring in %s, with no typing dots',
      async (language, said) => {
        // Arrange
        await act(() => i18n.changeLanguage(language));
        const { client, container } = renderWithOffice(<FloorPage />, {
          ...route,
          snapshot: reference,
        });

        // Act
        sendTasks(client, [taskOf('task-1', { desk: true, status: 'idle' })]);

        // Assert
        expect({
          bubble: bubbles(container)[0],
          dots: container.querySelector('[data-bubble]')?.querySelectorAll('.typing-dot').length,
        }).toEqual({ bubble: ['work', said], dots: 0 });
        await act(() => i18n.changeLanguage('en'));
      },
    );

    it('puts a task’s new title on the name card', () => {
      // Arrange
      const { client, container } = renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: reference,
      });

      // Act
      sendTasks(client, [taskOf('task-2', { title: 'Write the guide' })]);

      // Assert
      expect(cards(container)).toEqual([
        'Working · Fix the VAT rounding',
        'Working · Write the guide',
        'Working · Test the cart',
      ]);
    });

    it('seats a new hire at a desk of their department', () => {
      // Arrange
      const { client } = renderWithOffice(<FloorPage />, { ...route, snapshot: reference });

      // Act
      send(client, {
        ...reference,
        staff: [
          ...reference.staff,
          aPerson({ id: 'staff-5', name: 'Barbara', departmentId: 'dep-2' }),
        ],
        tasks: [
          ...reference.tasks,
          aTask({ id: 'task-5', staffId: 'staff-5', title: 'Review it' }),
        ],
      });

      // Assert
      expect(scenePeople()).toEqual([
        'Ada, Working',
        'Grace, Working',
        'Linus, Working',
        'Barbara, Working',
      ]);
    });

    it('leaves no trace of a person who left: no desk, card or bubble of theirs', () => {
      // Arrange
      const { client, container } = renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: reference,
      });

      // Act
      send(client, {
        ...reference,
        staff: reference.staff.filter((person) => person.id !== 'staff-2'),
        tasks: reference.tasks.filter((task) => task.id !== 'task-2'),
      });

      // Assert
      expect({
        people: scenePeople(),
        cards: cards(container),
        bubbles: bubbles(container).length,
        nameCard: container.querySelector('[data-name-card="Grace"]'),
      }).toEqual({
        people: ['Ada, Working', 'Linus, Working'],
        cards: ['Working · Fix the VAT rounding', 'Working · Test the cart'],
        bubbles: 2,
        nameCard: null,
      });
    });

    it('keeps a person whose task closed at their desk until the office lets them go, with no bubble over it', () => {
      // Arrange
      const { client, container } = renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: reference,
      });

      // Act
      sendTasks(client, [
        taskOf('task-1', { status: 'closed', closedAt: reference.tasks[0]!.createdAt }),
      ]);
      const closed = { people: scenePeople(), bubbles: bubbles(container).length };
      send(client, {
        ...reference,
        staff: reference.staff.filter((person) => person.id !== 'staff-1'),
        tasks: reference.tasks.filter((task) => task.id !== 'task-1'),
      });

      // Assert
      expect({
        closed,
        left: scenePeople(),
        lounge: screen.queryByRole('group', { name: 'Lounge' }),
      }).toEqual({
        closed: { people: ['Ada, No task', 'Grace, Working', 'Linus, Working'], bubbles: 2 },
        left: ['Grace, Working', 'Linus, Working'],
        lounge: null,
      });
    });

    it('shows the new tokens in the hover card of a person whose card is open', async () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const { client, user } = renderWithOffice(<FloorPage />, { ...route, snapshot: reference });
      await user.hover(screen.getByRole('button', { name: 'Ada, Working' }));
      await act(() => vi.advanceTimersByTimeAsync(HOVER_DELAY_MS));
      await screen.findByText('1K tokens today');

      // Act
      send(client, {
        ...reference,
        staff: reference.staff.map((person) =>
          person.id === 'staff-1' ? { ...person, tokensToday: 25_000 } : person,
        ),
      });

      // Assert
      expect({
        now: screen.queryByText('25K tokens today'),
        before: screen.queryByText('1K tokens today'),
      }).toEqual({ now: expect.any(HTMLElement), before: null });
    });
  });

  describe('a person’s card in the side pane', () => {
    it('shows the task’s new title and state when a tasks event changes it', () => {
      // Arrange
      const { client } = renderDock(reference, ['staff-1']);

      // Act
      sendTasks(client, [taskOf('task-1', { title: 'Round VAT up', status: 'waiting' })]);

      // Assert
      expect(onNow().querySelector('p')?.textContent).toBe('Round VAT up');
      expect(within(onNow()).getByText('Needs you')).toBeInTheDocument();
    });

    it('shows the new tokens when a snapshot changes them', () => {
      // Arrange
      const { client } = renderDock(reference, ['staff-1']);

      // Act
      send(client, {
        ...reference,
        staff: reference.staff.map((person) =>
          person.id === 'staff-1' ? { ...person, tokensToday: 340_000 } : person,
        ),
      });

      // Assert
      expect(screen.getByText('Tokens today').nextSibling?.textContent).toBe('340K');
    });

    it('shows the person as free when their task is deleted from the office', () => {
      // Arrange
      const { client } = renderDock(reference, ['staff-1']);

      // Act
      send(client, { ...reference, tasks: reference.tasks.filter((task) => task.id !== 'task-1') });

      // Assert
      expect({
        onNow: screen.queryByRole('region', { name: 'On now' }),
        free: screen.getByRole('article', { name: 'Ada' }).textContent?.includes('No task'),
      }).toEqual({ onNow: null, free: true });
    });

    it('drops the tab of a person who was fired, and shows the one still followed', () => {
      // Arrange
      const { client } = renderDock(reference, ['staff-2', 'staff-1']);

      // Act
      send(client, {
        ...reference,
        staff: reference.staff.filter((person) => person.id !== 'staff-1'),
        tasks: reference.tasks.filter((task) => task.id !== 'task-1'),
      });

      // Assert
      expect({
        tabs: within(screen.getByRole('tablist', { name: 'People tabs' }))
          .getAllByRole('tab')
          .map((tab) => tab.lastChild?.textContent),
        shown: screen.getByRole('article').getAttribute('aria-label'),
      }).toEqual({ tabs: ['Grace'], shown: 'Grace' });
    });
  });

  describe('the board', () => {
    beforeEach(() => localStorage.setItem(LOOK_KEY, 'board'));

    it('moves a task’s card between the whiteboard’s columns when its state changes', () => {
      // Arrange
      const { client } = renderWithOffice(<FloorPage />, { ...route, snapshot: reference });
      const before = lanes();

      // Act
      sendTasks(client, [taskOf('task-2', { status: 'waiting' })]);

      // Assert
      expect({ before, after: lanes() }).toEqual({
        before: {
          Queued: '0',
          Working: '3',
          'Needs you': '0',
          Failed: '0',
          'Ready for review': '0',
          'Next round': '0',
        },
        after: {
          Queued: '0',
          Working: '2',
          'Needs you': '1',
          Failed: '0',
          'Ready for review': '0',
          'Next round': '0',
        },
      });
    });

    it('keeps a person whose task closed in their department, with no Lounge column, until the office lets them go', () => {
      // Arrange
      const { client } = renderWithOffice(<FloorPage />, { ...route, snapshot: reference });
      const closed = changeTask(reference, 'task-3', {
        status: 'closed',
        closedAt: reference.tasks[0]!.createdAt,
      });

      // Act
      send(client, closed);
      const before = names(boardSections());
      send(client, { ...closed, staff: closed.staff.filter((person) => person.id !== 'staff-3') });

      // Assert
      expect({
        before,
        left: names(boardSections()),
        lounge: screen.queryByRole('region', { name: 'Lounge' }),
      }).toEqual({
        before: { Engineering: ['Ada', 'Grace'], Quality: ['Linus'] },
        left: { Engineering: ['Ada', 'Grace'], Quality: [] },
        lounge: null,
      });
    });

    it('lists no one who was fired, and a new hire in their department', () => {
      // Arrange
      const { client } = renderWithOffice(<FloorPage />, { ...route, snapshot: reference });

      // Act
      send(client, {
        ...reference,
        staff: [
          ...reference.staff.filter((person) => person.id !== 'staff-1'),
          aPerson({ id: 'staff-5', name: 'Barbara' }),
        ],
        tasks: [
          ...reference.tasks.filter((task) => task.id !== 'task-1'),
          aTask({ id: 'task-5', staffId: 'staff-5' }),
        ],
      });

      // Assert
      expect(names(boardSections())).toEqual({
        Engineering: ['Grace', 'Barbara'],
        Quality: ['Linus'],
      });
    });
  });

  describe('switching floor', () => {
    it('shows the new floor’s scene and people at once, none of the floor before', () => {
      // Arrange
      renderWithOffice(
        <>
          <FloorPage />
          <Navigator />
        </>,
        { ...route, snapshot: reference },
      );

      // Act
      act(() => navigation.go('/floors/floor-2'));

      // Assert
      expect({
        before: screen.queryByRole('group', { name: 'The office on orders-api' }),
        people: scenePeople('billing-api'),
      }).toEqual({ before: null, people: ['Hedy, Working'] });
    });

    it('shows the new floor’s board at once, and its changes after', () => {
      // Arrange
      localStorage.setItem(LOOK_KEY, 'board');
      const { client } = renderWithOffice(
        <>
          <FloorPage />
          <Navigator />
        </>,
        { ...route, snapshot: reference },
      );

      // Act
      act(() => navigation.go('/floors/floor-2'));
      const switched = { lanes: lanes(), billing: billingNames() };
      sendTasks(client, [taskOf('task-9', { status: 'waiting' })]);

      // Assert
      expect({
        switched,
        engineering: screen.queryByRole('region', { name: 'Engineering' }),
        changed: lanes(),
      }).toEqual({
        switched: {
          lanes: {
            Queued: '0',
            Working: '1',
            'Needs you': '0',
            Failed: '0',
            'Ready for review': '0',
            'Next round': '0',
          },
          billing: ['Hedy'],
        },
        engineering: null,
        changed: {
          Queued: '0',
          Working: '0',
          'Needs you': '1',
          Failed: '0',
          'Ready for review': '0',
          'Next round': '0',
        },
      });
    });

    it('shows the floor’s own people again after going back to it', () => {
      // Arrange
      const { client } = renderWithOffice(
        <>
          <FloorPage />
          <Navigator />
        </>,
        { ...route, snapshot: reference },
      );
      act(() => navigation.go('/floors/floor-2'));
      sendTasks(client, [taskOf('task-1', { status: 'waiting' })]);

      // Act
      act(() => navigation.go('/floors/floor-1'));

      // Assert
      expect(scenePeople()).toEqual([
        'Ada, Needs you, a question',
        'Grace, Working',
        'Linus, Working',
      ]);
    });
  });

  describe('after a reconnect', () => {
    it('leaves the scene right when the full snapshot brings several changes at once', () => {
      // Arrange
      const { client, container } = renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: reference,
      });

      // Act
      act(() => client.status('offline'));
      act(() => client.status('online'));
      send(client, reconnected);

      // Assert
      expect({
        people: scenePeople(),
        lounge: screen.queryByRole('group', { name: 'Lounge' }),
        cards: cards(container),
        bubbles: bubbles(container),
      }).toEqual({
        // Linus is drawn once, at his desk; Ada, fired, is nowhere.
        people: ['Grace, Needs you, a question', 'Linus, No task', 'Barbara, Working'],
        lounge: null,
        cards: ['Needs you · Write the guide', 'Working · Review it'],
        bubbles: [
          ['hand', 'Needs you · a question'],
          ['work', 'thinking…'],
        ],
      });
    });

    it('leaves the board right when the full snapshot brings several changes at once', () => {
      // Arrange
      localStorage.setItem(LOOK_KEY, 'board');
      const { client } = renderWithOffice(<FloorPage />, { ...route, snapshot: reference });

      // Act
      act(() => client.status('offline'));
      act(() => client.status('online'));
      send(client, reconnected);

      // Assert
      expect({ lanes: lanes(), sections: names(boardSections()) }).toEqual({
        lanes: {
          Queued: '0',
          Working: '1',
          'Needs you': '1',
          Failed: '0',
          'Ready for review': '0',
          'Next round': '0',
        },
        sections: { Engineering: ['Grace'], Quality: ['Linus', 'Barbara'] },
      });
    });

    it('leaves a person’s card right when the full snapshot brings several changes at once', () => {
      // Arrange
      const { client } = renderDock(reference, ['staff-3', 'staff-2']);

      // Act
      act(() => client.status('offline'));
      act(() => client.status('online'));
      send(client, reconnected);

      // Assert
      expect({
        title: onNow().querySelector('p')?.textContent,
        state: within(onNow()).queryByText('Needs you') !== null,
        tokens: screen.getByText('Tokens today').nextSibling?.textContent,
      }).toEqual({ title: 'Write the guide', state: true, tokens: '7K' });
    });
  });

  describe('clocks', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      vi.setSystemTime(new Date('2026-12-12T12:00:45.000Z'));
    });

    it('moves the wall clock’s minute hand after 30 seconds with no other update', () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot: reference });
      const before = minuteHand();

      // Act
      act(() => vi.advanceTimersByTime(30_000));

      // Assert
      expect({ before, after: minuteHand() }).toEqual({
        before: `rotate(${new Date('2026-12-12T12:00:45.000Z').getMinutes() * 6})`,
        after: `rotate(${new Date().getMinutes() * 6})`,
      });
      expect(minuteHand()).not.toBe(before);
    });

    it('moves the board’s clock after 30 seconds with no other update', () => {
      // Arrange
      localStorage.setItem(LOOK_KEY, 'board');
      renderWithOffice(<FloorPage />, { ...route, snapshot: reference });
      const before = boardTime();

      // Act
      act(() => vi.advanceTimersByTime(30_000));

      // Assert
      expect({ before, after: boardTime() }).toEqual({
        before: `The time is ${hhmm(new Date('2026-12-12T12:00:45.000Z'))}`,
        after: `The time is ${hhmm(new Date())}`,
      });
      expect(boardTime()).not.toBe(before);
    });

    it('ticks a repeating task’s countdown every second with no other update', () => {
      // Arrange
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: counting });
      const countdown = () =>
        bubbles(container).find(([tone]) => tone === 'next')?.[1] ??
        bubbles(container)
          .map(([, text]) => text)
          .find((text) => text?.startsWith('next round'));
      const seen = [countdown()];

      // Act
      for (let second = 0; second < 3; second++) {
        act(() => vi.advanceTimersByTime(1000));
        seen.push(countdown());
      }

      // Assert
      expect(seen).toEqual([
        'next round in 1:15',
        'next round in 1:14',
        'next round in 1:13',
        'next round in 1:12',
      ]);
    });

    it('ticks the board clock’s countdown to the next round with no other update', () => {
      // Arrange
      localStorage.setItem(LOOK_KEY, 'board');
      // The round is 1:35 away, which the card rounds to 2 minutes; 6 seconds later it is 1:29, which it rounds to 1.
      renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: changeTask(counting, 'task-2', {
          repeat: { ...counting.tasks[1]!.repeat!, nextRunAt: '2026-12-12T12:02:20.000Z' },
        }),
      });
      const round = () =>
        within(screen.getByRole('button', { name: 'Wall clock' })).getByText(/round/).textContent;
      const before = round();

      // Act
      act(() => vi.advanceTimersByTime(6_000));

      // Assert
      expect({ before, after: round() }).toEqual({
        before: 'Next round in 2 minutes',
        after: 'Next round in 1 minute',
      });
    });
  });
});

/** The floor after a reconnect: Ada fired, Linus done, Grace waiting with a new title and tokens, Barbara hired. */
const reconnected: OfficeSnapshot = {
  ...reference,
  staff: [
    aPerson({ id: 'staff-2', name: 'Grace', tokensToday: 7_000 }),
    aPerson({ id: 'staff-3', name: 'Linus', departmentId: 'dep-2' }),
    aPerson({ id: 'staff-5', name: 'Barbara', departmentId: 'dep-2' }),
    reference.staff[3]!,
  ],
  tasks: [
    aTask({ id: 'task-2', staffId: 'staff-2', title: 'Write the guide', status: 'waiting' }),
    aTask({
      id: 'task-3',
      staffId: 'staff-3',
      title: 'Test the cart',
      status: 'closed',
      closedAt: '2026-12-11T10:00:00.000Z',
    }),
    aTask({ id: 'task-5', staffId: 'staff-5', title: 'Review it' }),
    reference.tasks[3]!,
  ],
};

/** Grace waits for her repeating task's next round, 1:15 after the clock's start. */
const counting: OfficeSnapshot = changeTask(reference, 'task-2', {
  status: 'idle',
  repeat: {
    instruction: 'Check',
    everySeconds: 60,
    paused: false,
    runs: 1,
    nextRunAt: '2026-12-12T12:02:00.000Z',
  },
});

const names = (sections: Record<string, string[]>) =>
  Object.fromEntries(
    Object.entries(sections).map(([name, people]) => [
      name,
      people.map((text) =>
        ['Ada', 'Grace', 'Linus', 'Barbara', 'Hedy'].find((who) => text.includes(who)),
      ),
    ]),
  );

const billingNames = () =>
  within(screen.getByRole('region', { name: 'Billing' }))
    .getAllByRole('listitem')
    .map((item) => ['Hedy'].find((who) => item.textContent?.includes(who)));

const minuteHand = () =>
  screen
    .getByRole('button', { name: 'Wall clock' })
    .querySelector('line[y2="-16"]')
    ?.getAttribute('transform');

const boardTime = () =>
  screen.getByRole('img', { name: /^The time is/ }).getAttribute('aria-label');

const hhmm = (date: Date) =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
