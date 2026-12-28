import type {
  OfficeSnapshot,
  PermissionRequestView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { Link } from 'react-router-dom';
import { aFloor, aPerson, aSnapshot, aTask, NOW } from '../../../../test/fixtures';
import { eventually } from '../../../../test/flush';
import { DOCK_KEY } from '../../../../test/kept-keys';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { Elevator } from '../../app/shell/Elevator';
import { AttentionCenter } from '../../components/attention/AttentionCenter';
import { readDock } from '../../components/dock/DockState';
import i18n from '../../i18n/i18n';
import { FloorPage } from './FloorPage';

const route = { route: '/floors/floor-1', path: '/floors/:floorId' };

const RAIL_KEY = 'cubo.floorRail';

const EARLY = '2026-12-11T09:00:00.000Z';
const LATE = '2026-12-11T09:30:00.000Z';

function aRequest(requestedAt: string): PermissionRequestView {
  return {
    id: `perm-${requestedAt}`,
    title: 'Run npm test',
    digest: 'npm test',
    always: true,
    options: [
      { id: 'yes', name: 'Allow once', kind: 'allow_once' },
      { id: 'no', name: 'Reject', kind: 'reject_once' },
    ],
    requestedAt,
  };
}

const floors = [
  aFloor({ departments: [{ id: 'dep-1', name: 'Engineering', color: 'violet' }] }),
  aFloor({ id: 'floor-2', name: 'Elsewhere' }),
];

const staff = [
  aPerson(),
  aPerson({ id: 'staff-2', name: 'Grace' }),
  aPerson({ id: 'staff-3', name: 'Linus' }),
  aPerson({ id: 'staff-9', name: 'Far', floorId: 'floor-2' }),
];

const asking = aTask({
  id: 'ask',
  title: 'Add the cart',
  status: 'waiting',
  pendingPermission: aRequest(EARLY),
});

const failing = aTask({
  id: 'broken',
  staffId: 'staff-2',
  title: 'Broken build',
  status: 'failed',
  updatedAt: LATE,
  failure: { reason: 'turn', message: 'The tests did not run.' },
});

/** Ada asks for a permission, Grace's task failed later, Linus works; someone on another floor fails too. */
const busy = aSnapshot({
  floors,
  staff,
  tasks: [
    asking,
    failing,
    aTask({ id: 'work', staffId: 'staff-3', title: 'Write docs' }),
    aTask({
      id: 'far',
      floorId: 'floor-2',
      staffId: 'staff-9',
      title: 'Far away',
      status: 'failed',
    }),
  ],
});

const rail = () => screen.getByRole('complementary', { name: /^(Needs you|Precisa de si)$/ });

const railCards = () =>
  within(
    within(rail()).getByRole('list', { name: /^(What needs you|O que precisa de si)/ }),
  ).getAllByRole('listitem');

const counter = (column: string) =>
  document.querySelector(`[data-counter="${column}"]`)?.textContent;

const answered = (snapshot: OfficeSnapshot, change: (task: TaskView) => TaskView, id: string) =>
  structuredClone({
    ...snapshot,
    tasks: snapshot.tasks.map((task) => (task.id === id ? change(task) : task)),
  });

describe('FloorPage · the Needs-you rail', () => {
  afterEach(async () => {
    localStorage.clear();
    vi.useRealTimers();
    await act(() => i18n.changeLanguage('en'));
  });

  describe('Render', () => {
    it('lists this floor’s needs and failures, the newest first, each with who, which task and its actions', () => {
      // Arrange
      renderWithOffice(<FloorPage />, { ...route, snapshot: busy });

      // Act
      const cards = railCards();

      // Assert
      expect({
        heading: within(rail()).getByRole('heading').textContent,
        cards: cards.map((card) => card.querySelector('[data-state-tag]')?.textContent),
        who: cards.map((card) => within(card).queryByText(/ on “/)?.textContent),
        failed: within(cards[0]!)
          .getAllByRole('button')
          .map((button) => button.textContent),
        asked: within(cards[1]!)
          .getAllByRole('button')
          .map((button) => button.textContent),
      }).toEqual({
        heading: 'Needs you1 · 1 failed',
        cards: ['Failed', 'Needs you · approve Run npm test'],
        who: [
          expect.stringMatching(/^Grace on “Broken build” · /),
          expect.stringMatching(/^Ada on “Add the cart” · /),
        ],
        failed: ['Retry', 'Read the error', 'Give to someone else'],
        asked: ['Allow', 'Always on this floor', 'Deny'],
      });
    });

    it('says nothing needs you, and lists the floor’s work ready for review with Merge when its checks passed', () => {
      // Arrange
      const passed = { title: 'Tests', command: 'npm test', passed: true, output: '' };
      const calm = aSnapshot({
        floors,
        staff,
        tasks: [
          aTask({
            id: 'packet',
            title: 'Ship the cart',
            status: 'idle',
            worktree: { repository: '/r', path: '/w', branch: 'task/cart' },
            review: { since: NOW, summary: 'Done', checks: [passed] },
          }),
          aTask({
            id: 'far-packet',
            floorId: 'floor-2',
            staffId: 'staff-9',
            status: 'idle',
            review: { since: NOW, summary: 'Done', checks: [] },
          }),
        ],
      });

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: calm });

      // Assert
      const ready = within(rail()).getAllByRole('listitem');
      expect({
        empty: within(rail()).getByText('Nothing needs you').textContent,
        ready: ready.map((card) => card.querySelector('.font-medium')?.textContent),
        actions: [
          ...within(ready[0]!).getAllByRole('button'),
          ...within(ready[0]!).getAllByRole('link'),
        ].map((each) => each.textContent),
      }).toEqual({
        empty: 'Nothing needs you',
        ready: ['Ship the cart'],
        actions: ['Merge', 'Open in Review'],
      });
    });

    it('labels each wall counter in words, with plurals, and the next round', () => {
      // Arrange
      const rounds = aSnapshot({
        floors,
        staff,
        tasks: [
          ...busy.tasks,
          aTask({
            id: 'round',
            staffId: 'staff-3',
            status: 'idle',
            title: 'Nightly',
            repeat: {
              instruction: 'Run the nightly checks',
              everySeconds: 3600,
              nextRunAt: new Date(Date.now() + 5 * 60_000).toISOString(),
              paused: false,
              runs: 1,
            },
          }),
        ],
      });

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: rounds });
      const english = screen
        .getAllByRole('listitem')
        .filter((item) => item.closest('[aria-label="The floor at a glance"]'))
        .map((item) => item.textContent);

      // Assert
      expect(english).toEqual([
        '1working',
        '1needs you',
        '0to review',
        '0queued',
        '1failed',
        '5 minnext round',
      ]);
    });

    it('says the counters and the rail in Portuguese', async () => {
      // Arrange
      const two = aSnapshot({
        floors,
        staff,
        tasks: [
          asking,
          aTask({
            id: 'ask-2',
            staffId: 'staff-2',
            status: 'waiting',
            pendingPermission: { ...aRequest(LATE), title: 'Edit a.ts' },
          }),
        ],
      });
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: two });

      // Assert
      expect({
        rail: within(rail()).getByRole('heading').textContent,
        needsYou: counter('needsYou'),
        working: counter('working'),
        button: screen.getByRole('button', { name: 'Precisa de si · 2' }).textContent,
        fold: within(rail()).getByRole('button', { name: 'Recolher a lista do que precisa de si' })
          .tagName,
      }).toEqual({
        rail: 'Precisa de si2',
        needsYou: '2precisam de si',
        working: '0a trabalhar',
        button: 'Precisa de si · 2',
        fold: 'BUTTON',
      });
    });

    it('stays beside the board too, without the scene’s counters', async () => {
      // Arrange
      localStorage.setItem('cubo.floorLook', 'board');

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: busy });

      // Assert
      expect({
        rail: railCards().length,
        counters: screen.queryByRole('list', { name: 'The floor at a glance' }),
      }).toEqual({ rail: 2, counters: null });
    });
  });

  describe('Behavior', () => {
    it('answers from the rail, and the rail, the floor list, the bell, the counter and the lamp drop together', async () => {
      // Arrange
      const { user, client, container } = renderWithOffice(
        <>
          <Elevator />
          <AttentionCenter />
          <FloorPage />
        </>,
        { ...route, snapshot: busy },
      );
      const before = {
        rail: railCards().length,
        bell: screen.getByRole('button', { name: /^Attention:/ }).getAttribute('aria-label'),
        floorList: screen.getAllByText('1 needs you').length,
        counter: counter('needsYou'),
        lamps: container.querySelectorAll('[data-light]').length,
      };

      // Act
      await user.click(within(railCards()[1]!).getByRole('button', { name: 'Allow' }));
      await eventually(() =>
        expect(client.commands).toContainEqual({
          name: 'tasks.answer',
          input: { taskId: 'ask', cardId: `perm-${EARLY}`, optionId: 'yes' },
        }),
      );
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: answered(
            busy,
            ({ pendingPermission: _, ...task }) => ({ ...task, status: 'working' }),
            'ask',
          ),
        }),
      );

      // Assert
      expect({
        before,
        after: {
          rail: railCards().length,
          bell: screen.getByRole('button', { name: /^Attention:/ }).getAttribute('aria-label'),
          floorList: screen.queryAllByText('1 needs you').length,
          counter: counter('needsYou'),
          lamps: container.querySelectorAll('[data-light]').length,
        },
      }).toEqual({
        before: {
          rail: 2,
          bell: 'Attention: 3 decisions waiting',
          floorList: 2,
          counter: '1needs you',
          lamps: 1,
        },
        after: {
          rail: 1,
          bell: 'Attention: 2 decisions waiting',
          floorList: 0,
          counter: '0need you',
          lamps: 0,
        },
      });
    });

    it.each([
      {
        language: 'en',
        asked: '2 people on 2 tasks',
        button: 'Needs you · 2',
        counter: '2need you',
        floorList: '2 need you',
        allowAll: 'Allow all',
        cleared: { button: 'Needs you · 0', counter: '0need you', empty: 'Nothing needs you' },
      },
      {
        language: 'pt-PT',
        asked: '2 pessoas em 2 tarefas',
        button: 'Precisa de si · 2',
        counter: '2precisam de si',
        floorList: '2 precisam de si',
        allowAll: 'Autorizar todos',
        cleared: {
          button: 'Precisa de si · 0',
          counter: '0precisam de si',
          empty: 'Nada precisa de si',
        },
      },
    ])(
      'counts two people asking the same permission as 2 on one card, and Allow all clears both ($language)',
      async ({ language, asked, button, counter: needing, floorList, allowAll, cleared }) => {
        // Arrange
        const same = aSnapshot({
          floors,
          staff,
          tasks: [
            asking,
            aTask({
              id: 'ask-2',
              staffId: 'staff-2',
              title: 'Fix the cart',
              status: 'waiting',
              pendingPermission: aRequest(LATE),
            }),
          ],
        });
        await act(() => i18n.changeLanguage(language));
        const { user, client } = renderWithOffice(
          <>
            <Elevator />
            <FloorPage />
          </>,
          { ...route, snapshot: same },
        );
        const before = {
          cards: railCards().length,
          asked: within(railCards()[0]!).getByText(new RegExp(`^${asked} · `)).tagName,
          rail: within(rail()).getByRole('heading').textContent,
          button: screen.getByRole('button', { name: button }).textContent,
          counter: counter('needsYou'),
          floorList: screen.getAllByText(floorList).length > 0,
        };

        // Act
        await user.click(within(railCards()[0]!).getByRole('button', { name: allowAll }));
        await eventually(() =>
          expect(client.commands.filter((command) => command.name === 'tasks.answer')).toEqual([
            {
              name: 'tasks.answer',
              input: { taskId: 'ask', cardId: `perm-${EARLY}`, optionId: 'yes' },
            },
            {
              name: 'tasks.answer',
              input: { taskId: 'ask-2', cardId: `perm-${LATE}`, optionId: 'yes' },
            },
          ]),
        );
        act(() =>
          client.emit({
            type: 'snapshot',
            snapshot: structuredClone({
              ...same,
              tasks: same.tasks.map(({ pendingPermission: _, ...task }) => ({
                ...task,
                status: 'working' as const,
              })),
            }),
          }),
        );

        // Assert
        expect({
          before,
          after: {
            button: screen.getByRole('button', { name: cleared.button }).textContent,
            counter: counter('needsYou'),
            empty: within(rail()).getByText(cleared.empty).textContent,
          },
        }).toEqual({
          before: {
            cards: 1,
            asked: 'P',
            rail: `${i18n.t('floor.rail.title')}2`,
            button,
            counter: needing,
            floorList: true,
          },
          after: cleared,
        });
      },
    );

    it.each([
      {
        language: 'en',
        heading: 'Needs you2 · 1 failed',
        button: 'Needs you · 2 · 1 failed',
        counters: { needsYou: '2need you', failed: '1failed' },
        floorList: ['2 need you', '1 failed'],
        bell: 'Attention: 3 decisions waiting',
      },
      {
        language: 'pt-PT',
        heading: 'Precisa de si2 · 1 falhou',
        button: 'Precisa de si · 2 · 1 falhou',
        counters: { needsYou: '2precisam de si', failed: '1falhou' },
        floorList: ['2 precisam de si', '1 falhou'],
        bell: 'Atenção: 3 decisões à espera',
      },
    ])(
      'gives the same total on the rail, the wall, the floor list and the bell: tasks, plus failures ($language)',
      async ({ language, heading, button, counters, floorList, bell }) => {
        // Arrange
        const oneFloor = aSnapshot({
          floors,
          staff,
          tasks: [
            asking,
            aTask({
              id: 'ask-2',
              staffId: 'staff-3',
              title: 'Fix the cart',
              status: 'waiting',
              pendingPermission: aRequest(LATE),
            }),
            failing,
          ],
        });
        await act(() => i18n.changeLanguage(language));

        // Act
        renderWithOffice(
          <>
            <Elevator />
            <AttentionCenter />
            <FloorPage />
          </>,
          { ...route, snapshot: oneFloor },
        );

        // Assert
        expect({
          cards: railCards().length,
          heading: within(rail()).getByRole('heading').textContent,
          button: screen.getByRole('button', { name: button }).textContent,
          counters: { needsYou: counter('needsYou'), failed: counter('failed') },
          floorList: floorList.map((words) => screen.getAllByText(words).length > 0),
          bell: screen.getByRole('button', { name: bell }).textContent,
        }).toEqual({
          cards: 2,
          heading,
          button,
          counters,
          floorList: [true, true],
          bell: '3',
        });
      },
    );

    it.each([
      { language: 'en', button: 'Needs you · 1 failed', heading: 'Needs you · 1 failed' },
      {
        language: 'pt-PT',
        button: 'Precisa de si · 1 falhou',
        heading: 'Precisa de si · 1 falhou',
      },
    ])(
      'reads only the failure on a floor where nothing else needs you, never "· 0" with a card in it ($language)',
      async ({ language, button, heading }) => {
        // Arrange
        await act(() => i18n.changeLanguage(language));

        // Act
        renderWithOffice(<FloorPage />, {
          ...route,
          snapshot: aSnapshot({ floors, staff, tasks: [failing] }),
        });

        // Assert
        expect({
          cards: railCards().length,
          heading: within(rail()).getByRole('heading').textContent,
          warm: screen.getByRole('button', { name: button }).className.includes('border-warning'),
        }).toEqual({ cards: 1, heading, warm: true });
      },
    );

    it('rings the picked person in the scene and opens their tab beside the floor, for a while', () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });

      // Act
      fireEvent.click(within(railCards()[0]!).getByText(/on “Broken build”/));
      const ringed = container.querySelectorAll('[data-highlight]').length;
      const dock = readDock(localStorage.getItem(DOCK_KEY));
      act(() => vi.advanceTimersByTime(6000));

      // Assert
      expect({
        ringed,
        dock: { open: dock.open, pane: dock.pane, person: dock.person },
        drawer: locationSpy.current,
        after: container.querySelectorAll('[data-highlight]').length,
      }).toEqual({
        ringed: 1,
        dock: { open: true, pane: 'people', person: 'staff-2' },
        drawer: '/floors/floor-1',
        after: 0,
      });
    });

    it('rings the picked person’s card on the board', () => {
      // Arrange
      localStorage.setItem('cubo.floorLook', 'board');
      renderWithOffice(<FloorPage />, { ...route, snapshot: busy });

      // Act
      fireEvent.click(within(railCards()[1]!).getByText(/^Ada on/));

      // Assert
      expect(
        [...document.querySelectorAll('[data-highlighted]')].map((card) =>
          card.textContent?.slice(0, 3),
        ),
      ).toEqual(['Ada']);
    });

    it('picks a task waiting for nobody in particular without ringing anyone', () => {
      // Arrange
      const queued = aSnapshot({
        floors,
        staff,
        tasks: [aTask({ id: 'lost', staffId: undefined, status: 'failed', title: 'Lost' })],
      });
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: queued });

      // Act
      fireEvent.click(within(railCards()[0]!).getByText(/on “Lost”/));

      // Assert
      expect({
        ringed: container.querySelectorAll('[data-highlight]').length,
        opened: locationSpy.current,
      }).toEqual({ ringed: 0, opened: '/floors/floor-1?task=lost' });
    });

    it('folds the rail into its button, remembers it, and opens it again from the button', async () => {
      // Arrange
      const first = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const docked = rail().className;

      // Act
      await first.user.click(
        within(rail()).getByRole('button', { name: 'Fold the Needs-you list' }),
      );
      const folded = {
        rail: screen.queryByRole('complementary', { name: 'Needs you' }),
        kept: localStorage.getItem(RAIL_KEY),
        button: screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' }).className,
      };
      first.unmount();
      const second = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const remembered = screen.queryByRole('complementary', { name: 'Needs you' });
      await second.user.click(screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' }));

      // Assert
      expect({
        docked: docked.includes('hidden @4xl:flex'),
        folded: { ...folded, button: folded.button.includes('@4xl:hidden') },
        remembered,
        reopened: rail().className.includes('absolute'),
        kept: localStorage.getItem(RAIL_KEY),
        expanded: screen
          .getByRole('button', { name: 'Needs you · 1 · 1 failed' })
          .getAttribute('aria-expanded'),
      }).toEqual({
        docked: true,
        folded: { rail: null, kept: 'folded', button: false },
        remembered: null,
        reopened: true,
        kept: 'folded',
        expanded: 'true',
      });
    });

    it('docks the folded rail again from the rail opened over the view, and remembers it', async () => {
      // Arrange
      const first = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      await first.user.click(
        within(rail()).getByRole('button', { name: 'Fold the Needs-you list' }),
      );
      await first.user.click(screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' }));
      const dockButton = within(rail()).getByRole('button', { name: 'Dock the Needs-you list' });
      const offered = {
        fold: within(rail()).queryByRole('button', { name: 'Fold the Needs-you list' }),
        wideOnly: dockButton.className.includes('hidden @4xl:inline-flex'),
      };

      // Act
      await first.user.click(dockButton);
      const docked = {
        kept: localStorage.getItem(RAIL_KEY),
        rail: rail().className.includes('hidden @4xl:flex'),
        focused: document.activeElement === rail(),
      };
      first.unmount();
      renderWithOffice(<FloorPage />, { ...route, snapshot: busy });

      // Assert
      expect({
        offered,
        docked,
        reloaded: {
          rail: rail().className.includes('hidden @4xl:flex'),
          fold: within(rail()).getAllByRole('button', { name: 'Fold the Needs-you list' }).length,
        },
      }).toEqual({
        offered: { fold: null, wideOnly: true },
        docked: { kept: 'open', rail: true, focused: true },
        reloaded: { rail: true, fold: 1 },
      });
    });

    it('offers to dock the folded rail in Portuguese too', async () => {
      // Arrange
      localStorage.setItem(RAIL_KEY, 'folded');
      await act(() => i18n.changeLanguage('pt-PT'));
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });

      // Act
      await user.click(screen.getByRole('button', { name: 'Precisa de si · 1 · 1 falhou' }));
      const dock = within(rail()).queryByRole('button', {
        name: 'Fixar a lista do que precisa de si',
      });
      await act(() => i18n.changeLanguage('en'));

      // Assert
      expect(dock).not.toBeNull();
    });

    it('moves the wall counters left of the rail while it is open over the view, below the width it docks at', async () => {
      // Arrange
      const { user, container } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const signs = () => container.querySelector('[data-floor-signs]')?.className ?? '';
      const closed = signs().includes('@2xl:right-[21rem]');

      // Act
      await user.click(screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' }));
      const open = signs();
      await user.keyboard('{Escape}');

      // Assert
      expect({
        closed,
        open: [open.includes('@2xl:right-[21rem]'), open.includes('@4xl:right-3')],
        after: signs().includes('@2xl:right-[21rem]'),
      }).toEqual({ closed: false, open: [true, true], after: false });
    });

    it('opens the rail below its button on a floor too narrow to sit beside it, the counters stepping out', async () => {
      // Arrange
      const { user, container } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const counters = () => container.querySelector('[data-counters-box]')?.className ?? '';
      const closed = { counters: counters().includes('@max-2xl:hidden') };

      // Act
      await user.click(screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' }));

      // Assert
      expect({
        closed,
        open: {
          counters: counters().includes('@max-2xl:hidden'),
          rail: rail().className.includes('@max-2xl:top-14'),
        },
      }).toEqual({ closed: { counters: false }, open: { counters: true, rail: true } });
    });

    it('moves the board left of the rail while it is open over the view, below the width it docks at', async () => {
      // Arrange
      localStorage.setItem('cubo.floorLook', 'board');
      const { user, container } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const box = () => container.querySelector('[data-board-box]')?.className ?? '';
      const closed = box().includes('@2xl:pr-80');

      // Act
      await user.click(screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' }));

      // Assert
      expect({ closed, open: [box().includes('@2xl:pr-80'), box().includes('@4xl:pr-0')] }).toEqual(
        { closed: false, open: [true, true] },
      );
    });

    it('opens at the top of its list, not where it was last scrolled to', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const list = rail().querySelector<HTMLElement>('[data-decide-list]')!;
      list.scrollTop = 240;

      // Act
      await user.click(screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' }));

      // Assert
      expect(list.scrollTop).toBe(0);
    });

    it('keeps a row above the board for the Needs-you button wherever it shows, so it covers no card', async () => {
      // Arrange
      localStorage.setItem('cubo.floorLook', 'board');
      const { user, container } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const box = () => container.querySelector('[data-board-box]')?.className ?? '';
      const docked = box();

      // Act
      await user.click(within(rail()).getByRole('button', { name: 'Fold the Needs-you list' }));

      // Assert
      expect({
        docked: [docked.includes('pt-10'), docked.includes('@4xl:pt-0')],
        folded: [box().includes('pt-10'), box().includes('@4xl:pt-0')],
      }).toEqual({ docked: [true, true], folded: [true, false] });
    });

    it('takes focus into the rail it opens, closes it on Escape (not on other keys), and gives focus back to its button', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const button = screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' });
      const closed = {
        expanded: button.getAttribute('aria-expanded'),
        controls: button.getAttribute('aria-controls') === rail().id,
      };

      // Act
      await user.click(button);
      await user.keyboard('x');
      const opened = {
        expanded: button.getAttribute('aria-expanded'),
        focused: document.activeElement === rail(),
      };
      await user.keyboard('{Escape}');

      // Assert
      expect({
        closed,
        opened,
        after: {
          over: rail().className.includes('absolute'),
          expanded: button.getAttribute('aria-expanded'),
          focused: document.activeElement === button,
        },
      }).toEqual({
        closed: { expanded: 'false', controls: true },
        opened: { expanded: 'true', focused: true },
        after: { over: false, expanded: 'false', focused: true },
      });
    });

    it('gives focus back to the button when the rail folds, and names no rail while there is none', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });

      // Act
      await user.click(within(rail()).getByRole('button', { name: 'Fold the Needs-you list' }));

      // Assert
      const button = screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' });
      expect({
        focused: document.activeElement === button,
        controls: button.getAttribute('aria-controls'),
      }).toEqual({ focused: true, controls: null });
    });

    it('closes the rail opened over the view with its close button, giving focus back to the button', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const button = screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' });
      await user.click(button);

      // Act
      await user.click(within(rail()).getByRole('button', { name: 'Close the Needs-you list' }));

      // Assert
      expect(document.activeElement).toBe(button);
    });

    it('closes the rail opened over the view with a second press of its button, which stays beside it', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const button = screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' });
      await user.click(button);

      // Act
      await user.click(button);

      // Assert
      expect({
        over: rail().className.includes('absolute'),
        expanded: button.getAttribute('aria-expanded'),
      }).toEqual({ over: false, expanded: 'false' });
    });

    it('leaves the docked rail open on Escape: it is part of the page', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      rail().focus();

      // Act
      await user.keyboard('{Escape}');

      // Assert
      expect(rail().className.includes('hidden @4xl:flex')).toBe(true);
    });

    it('on a narrow screen opens over the view from its button and closes again, saving no fold', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const button = screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' });
      const narrowOnly = button.className.includes('@4xl:hidden');

      // Act
      await user.click(button);
      const over = rail().className.includes('absolute');
      await user.click(within(rail()).getByRole('button', { name: 'Close the Needs-you list' }));

      // Assert
      expect({
        narrowOnly,
        over,
        after: rail().className.includes('absolute'),
        kept: localStorage.getItem(RAIL_KEY),
      }).toEqual({ narrowOnly: true, over: true, after: false, kept: null });
    });

    it('closes the rail over the view when a card is picked, so the person shows', async () => {
      // Arrange
      const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      await user.click(screen.getByRole('button', { name: 'Needs you · 1 · 1 failed' }));

      // Act
      fireEvent.click(within(railCards()[0]!).getByText(/on “Broken build”/));

      // Assert
      expect(rail().className.includes('absolute')).toBe(false);
    });

    it('draws a hand-over line between two desks while the part is open, and takes it away when it reports', () => {
      // Arrange
      const handing = aSnapshot({
        floors,
        staff,
        tasks: [
          aTask({ id: 'lead', title: 'Ship the cart' }),
          aTask({ id: 'part', staffId: 'staff-2', parentTaskId: 'lead', title: 'Test the cart' }),
        ],
      });
      const { client, container } = renderWithOffice(<FloorPage />, {
        ...route,
        snapshot: handing,
      });
      const open = container.querySelectorAll('[data-handoff].handoff-flow').length;

      // Act
      act(() =>
        client.emit({
          type: 'snapshot',
          snapshot: answered(handing, (task) => ({ ...task, status: 'closed' }), 'part'),
        }),
      );

      // Assert
      expect({ open, reported: container.querySelectorAll('[data-handoff]').length }).toEqual({
        open: 1,
        reported: 0,
      });
    });
  });

  describe('Render of a due round and a hand-over off the desks', () => {
    it('says a round that is due now', () => {
      // Arrange
      const due = aSnapshot({
        floors,
        staff,
        tasks: [
          aTask({
            status: 'idle',
            repeat: {
              instruction: 'Run the nightly checks',
              everySeconds: 3600,
              nextRunAt: new Date(Date.now() - 60_000).toISOString(),
              paused: false,
              runs: 1,
            },
          }),
        ],
      });

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: due });

      // Assert
      expect(screen.getByText('now').closest('li')?.textContent).toBe('nownext round');
    });

    it('draws no line to someone who is not at a desk on the floor', () => {
      // Arrange
      const away = aSnapshot({
        floors,
        staff: [...staff, aPerson({ id: 'staff-5', name: 'Nowhere', departmentId: 'gone' })],
        tasks: [
          aTask({ id: 'lead', title: 'Ship the cart' }),
          aTask({ id: 'part', staffId: 'staff-5', parentTaskId: 'lead', title: 'Test it' }),
        ],
      });

      // Act
      const { container } = renderWithOffice(<FloorPage />, { ...route, snapshot: away });

      // Assert
      expect(container.querySelectorAll('[data-handoff]').length).toBe(0);
    });
  });

  describe('The scene on a narrow screen', () => {
    afterEach(() => vi.restoreAllMocks());

    it('keeps the scene at a readable smallest size on a phone, opens on its middle, and lets it pan and zoom', () => {
      // Arrange
      vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1000);
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360);
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(700);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500);

      // Act
      renderWithOffice(<FloorPage />, { ...route, snapshot: busy });
      const view = screen.getByRole('region', { name: 'Office view' });
      const scene = view.querySelector('svg')!;
      const [, , width, height] = scene.getAttribute('viewBox')!.split(' ').map(Number);

      // Assert
      expect({
        minWidth: Math.round(Number.parseFloat(scene.style.getPropertyValue('--scene-min-w'))),
        minHeight: Math.round(Number.parseFloat(scene.style.getPropertyValue('--scene-min-h'))),
        phoneOnly: scene.getAttribute('class')?.includes('max-sm:min-w-(--scene-min-w)'),
        scrolled: [view.scrollLeft, view.scrollTop],
        pans: view.getAttribute('aria-keyshortcuts'),
      }).toEqual({
        minWidth: Math.round(width! * 0.8),
        minHeight: Math.round(height! * 0.8),
        phoneOnly: true,
        scrolled: [320, 100],
        pans: 'ArrowLeft ArrowRight ArrowUp ArrowDown + - 0',
      });
    });

    it('opens on the middle again when the user goes to another floor', async () => {
      // Arrange
      vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1000);
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360);
      vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(700);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500);
      const twoFloors = aSnapshot({
        floors: [
          floors[0]!,
          aFloor({
            id: 'floor-2',
            name: 'Elsewhere',
            departments: [{ id: 'dep-2', name: 'Design', color: 'violet' }],
          }),
        ],
        staff,
      });
      const { user } = renderWithOffice(
        <>
          <Link to="/floors/floor-2">Elsewhere</Link>
          <FloorPage />
        </>,
        { ...route, snapshot: twoFloors },
      );
      const view = () => screen.getByRole('region', { name: 'Office view' });
      view().scrollLeft = 0;
      view().scrollTop = 0;

      // Act
      await user.click(screen.getByRole('link', { name: 'Elsewhere' }));

      // Assert
      expect([view().scrollLeft, view().scrollTop]).toEqual([320, 100]);
    });
  });

  describe('Behavior of the board card', () => {
    it('brings the picked person’s card into view where the browser can', () => {
      // Arrange
      localStorage.setItem('cubo.floorLook', 'board');
      const scrolled = vi.fn();
      Element.prototype.scrollIntoView = scrolled;
      renderWithOffice(<FloorPage />, { ...route, snapshot: busy });

      // Act
      fireEvent.click(within(railCards()[0]!).getByText(/on “Broken build”/));

      // Assert
      expect(scrolled).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' });
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });
  });
});
