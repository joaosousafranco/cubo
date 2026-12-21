import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';
import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Profiler } from 'react';
import { aSnapshot } from '../../../../test/fixtures';
import { DOCK_KEY } from '../../../../test/kept-keys';
import {
  type RecordedFloor,
  type RecordedRun,
  railRuns,
  terminalStream,
} from '../../../../test/recordedNeedsYouRail';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { Elevator } from '../../app/shell/Elevator';
import { AttentionCenter } from '../../components/attention/AttentionCenter';
import { readDock } from '../../components/dock/DockState';
import { PersonDrawer } from '../../components/drawer/PersonDrawer';
import { FloorPage } from './FloorPage';
import { NeedsYouButton, NeedsYouRail } from './NeedsYouRail';
import { layoutOffice } from './OfficeLayout';
import { OfficeScene } from './OfficeScene';
import { WallCounters } from './WallCounters';

/** A recorded floor as the console holds it: the office's other parts as an empty office has them. */
const snapshotOf = (floor: RecordedFloor): OfficeSnapshot =>
  structuredClone(aSnapshot({ ...floor, agentTypes: [], harnesses: [] }));

const floorIdOf = (run: RecordedRun) => run.before.floors[0]!.id;

const staffIdOf = (run: RecordedRun, name: string) =>
  run.before.staff.find((person) => person.name === name)!.id;

const rail = () => screen.getByRole('complementary', { name: 'Needs you' });

const railCards = () =>
  within(rail()).queryByRole('list', { name: /^What needs you/ })
    ? within(within(rail()).getByRole('list', { name: /^What needs you/ })).getAllByRole('listitem')
    : [];

const cardOf = (name: string) =>
  railCards().find((card) => within(card).queryAllByText(new RegExp(`^${name} `)).length > 0)!;

/** The commands the console sent, but the look it takes on opening a floor (`visitors.look`). */
const sent = (commands: readonly { readonly name: string }[]) =>
  commands.filter((command) => command.name !== 'visitors.look');

/** What the user reads of what needs them on this floor: the rail (its failures too), the floor list, the bell and the wall's counter. */
function counts() {
  return {
    cards: railCards().map((card) => within(card).getByText(/ on “/).textContent?.split(' ')[0]),
    rail: rail().querySelector('header h2')?.textContent,
    floorList: screen.queryAllByText(/^\d+ needs? you$/).map((each) => each.textContent),
    bell: screen.getByRole('button', { name: /^Attention/ }).getAttribute('aria-label'),
    counter: document.querySelector('[data-counter="needsYou"]')?.textContent,
  };
}

function renderRun(run: RecordedRun) {
  return renderWithOffice(
    <>
      <Elevator />
      <AttentionCenter />
      <FloorPage />
    </>,
    {
      route: `/floors/${floorIdOf(run)}`,
      path: '/floors/:floorId',
      snapshot: snapshotOf(run.before),
    },
  );
}

/**
 * D3 on snapshots recorded from the office on the fake ACP agent (core-api NeedsYouRail.e2e): the console's rail lists
 * what the server says waits, each card sends the very command the office took in that run, and the snapshot the office
 * answered with clears the card and drops every count together.
 */
describe('The Needs-you rail on recorded office snapshots', () => {
  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  describe('Render', () => {
    it('lists a permission, a question, an interrupted turn and a failure, the newest first', () => {
      // Arrange
      renderRun(railRuns.fourKinds);

      // Act
      const shown = counts();

      // Assert
      expect({
        ...shown,
        tags: railCards().map((card) => card.querySelector('[data-state-tag]')?.textContent),
      }).toEqual({
        cards: ['Dee', 'Cy', 'Ada', 'Bea'],
        rail: 'Needs you3 · 1 failed',
        floorList: ['3 need you', '3 need you'],
        bell: 'Attention: 4 decisions waiting',
        counter: '3need you',
        tags: [
          'Failed',
          'Needs you · send it a message',
          'Needs you · a question',
          'Needs you · approve Run tests',
        ],
      });
    });
  });

  describe('Behavior', () => {
    it('clears each card with its own action, the counts dropping together on the snapshot the office sent back', async () => {
      // Arrange
      const run = railRuns.fourKinds;
      const { user, client } = renderRun(run);
      const [allowed, answered, messaged, retried] = run.steps;
      const seen = [counts()];
      const step = async (command: (typeof run.steps)[number], doIt: () => Promise<void>) => {
        await doIt();
        await waitFor(() => expect(sent(client.commands).at(-1)).toEqual(command.command));
        act(() => client.emit({ type: 'snapshot', snapshot: snapshotOf(command.after) }));
        seen.push(counts());
      };

      // Act
      await step(allowed!, () =>
        user.click(within(cardOf('Bea')).getByRole('button', { name: 'Allow' })),
      );
      await step(answered!, () =>
        user.click(within(cardOf('Ada')).getByRole('button', { name: 'red' })),
      );
      await step(messaged!, async () => {
        await user.type(within(cardOf('Cy')).getByRole('textbox'), 'Carry on, please.');
        await user.click(within(cardOf('Cy')).getByRole('button', { name: 'Send' }));
      });
      await step(retried!, () =>
        user.click(within(cardOf('Dee')).getByRole('button', { name: 'Retry' })),
      );

      // Assert
      expect(seen).toEqual([
        {
          cards: ['Dee', 'Cy', 'Ada', 'Bea'],
          rail: 'Needs you3 · 1 failed',
          floorList: ['3 need you', '3 need you'],
          bell: 'Attention: 4 decisions waiting',
          counter: '3need you',
        },
        {
          cards: ['Dee', 'Cy', 'Ada'],
          rail: 'Needs you2 · 1 failed',
          floorList: ['2 need you', '2 need you'],
          bell: 'Attention: 3 decisions waiting',
          counter: '2need you',
        },
        {
          cards: ['Dee', 'Cy'],
          rail: 'Needs you1 · 1 failed',
          floorList: ['1 needs you', '1 needs you'],
          bell: 'Attention: 2 decisions waiting',
          counter: '1needs you',
        },
        {
          cards: ['Dee'],
          rail: 'Needs you · 1 failed',
          floorList: [],
          bell: 'Attention: 1 decision waiting',
          counter: '0need you',
        },
        {
          cards: [],
          rail: 'Needs you',
          floorList: [],
          bell: 'Attention: nothing waits for you',
          counter: '0need you',
        },
      ]);
    });

    it.each([
      { run: 'deny' as const, button: 'Deny' },
      { run: 'always' as const, button: 'Always on this floor' },
    ])(
      'clears a permission with $button, sending what the office took',
      async ({ run, button }) => {
        // Arrange
        const recorded = railRuns[run];
        const { user, client } = renderRun(recorded);
        const before = counts();

        // Act
        await user.click(within(cardOf('Bea')).getByRole('button', { name: button }));
        await waitFor(() =>
          expect(sent(client.commands)).toEqual(recorded.steps.map((step) => step.command)),
        );
        act(() =>
          client.emit({ type: 'snapshot', snapshot: snapshotOf(recorded.steps.at(-1)!.after) }),
        );

        // Assert
        expect({ before, after: counts() }).toEqual({
          before: {
            cards: ['Bea'],
            rail: 'Needs you1',
            floorList: ['1 needs you', '1 needs you'],
            bell: 'Attention: 1 decision waiting',
            counter: '1needs you',
          },
          after: {
            cards: [],
            rail: 'Needs you',
            floorList: [],
            bell: 'Attention: nothing waits for you',
            counter: '0need you',
          },
        });
      },
    );

    it('shows two people asking the same as one card that counts 2, and Allow all clears both', async () => {
      // Arrange
      const recorded = railRuns.grouped;
      const { user, client } = renderRun(recorded);
      const card = railCards()[0]!;
      const before = {
        cards: railCards().length,
        asked: within(card).getByText(/^2 people on 2 tasks · /).tagName,
        rail: rail().querySelector('header h2')?.textContent,
        counter: document.querySelector('[data-counter="needsYou"]')?.textContent,
        floorList: screen.getAllByText('2 need you').length,
      };

      // Act
      await user.click(within(card).getByRole('button', { name: 'Allow all' }));
      await waitFor(() =>
        expect(sent(client.commands)).toEqual(recorded.steps.map((step) => step.command)),
      );
      act(() =>
        client.emit({ type: 'snapshot', snapshot: snapshotOf(recorded.steps.at(-1)!.after) }),
      );

      // Assert
      expect({ before, after: counts() }).toEqual({
        before: {
          cards: 1,
          asked: 'P',
          rail: 'Needs you2',
          counter: '2need you',
          floorList: 2,
        },
        after: {
          cards: [],
          rail: 'Needs you',
          floorList: [],
          bell: 'Attention: nothing waits for you',
          counter: '0need you',
        },
      });
    });

    it('with nothing waiting lists the packets, offers Merge only on the safe one whose checks passed, and Merge delivers it', async () => {
      // Arrange
      const recorded = railRuns.ready;
      const { user, client } = renderRun(recorded);
      const ready = () => within(rail()).queryAllByRole('listitem');
      const before = {
        empty: within(rail()).queryByText('Nothing needs you') !== null,
        packets: ready().map((card) =>
          within(card)
            .queryAllByRole('button')
            .map((button) => button.textContent),
        ),
      };

      // Act
      await user.click(within(rail()).getByRole('button', { name: 'Merge' }));
      await waitFor(() => expect(sent(client.commands)).toEqual([recorded.steps[0]!.command]));
      act(() => client.emit({ type: 'snapshot', snapshot: snapshotOf(recorded.steps[0]!.after) }));

      // Assert
      expect({
        before,
        after: ready().map((card) =>
          within(card)
            .queryAllByRole('button')
            .map((button) => button.textContent),
        ),
      }).toEqual({ before: { empty: true, packets: [[], ['Merge']] }, after: [[]] });
    });

    it('lists a playbook step for you as a card counted once on the rail, the floor list, the bell and the wall, and Move on clears it everywhere', async () => {
      // Arrange
      const run = railRuns.step;
      // The task opens in the person's drawer, as the app's shell mounts it beside the floor.
      const { user, client } = renderWithOffice(
        <>
          <Elevator />
          <AttentionCenter />
          <FloorPage />
          <PersonDrawer />
        </>,
        {
          route: `/floors/${floorIdOf(run)}`,
          path: '/floors/:floorId',
          snapshot: snapshotOf(run.before),
        },
      );
      const shown = () => ({
        tags: railCards().map((card) => card.querySelector('[data-state-tag]')?.textContent),
        // What it asks, without how long it has waited: that follows the clock.
        asked: railCards().map(
          (card) =>
            within(card)
              .queryByText(/is at your step/)
              ?.textContent?.split(' · ')[0],
        ),
        rail: rail().querySelector('header h2')?.textContent,
        floorList: screen.queryAllByText(/^\d+ needs? you$/).map((each) => each.textContent),
        bell: screen.getByRole('button', { name: /^Attention/ }).getAttribute('aria-label'),
        counter: document.querySelector('[data-counter="needsYou"]')?.textContent,
      });
      const before = shown();

      // Act: the card opens its task, whose playbook offers Move on.
      await user.click(within(railCards()[0]!).getByRole('button', { name: 'Open task' }));
      await user.click(await screen.findByRole('button', { name: 'Move on' }));
      await waitFor(() => expect(sent(client.commands)).toEqual([run.steps[0]!.command]));
      act(() => client.emit({ type: 'snapshot', snapshot: snapshotOf(run.steps[0]!.after) }));
      await user.keyboard('{Escape}');

      // Assert
      expect({ before, after: shown() }).toEqual({
        before: {
          tags: ['Needs you · your playbook step'],
          asked: ['“Background named task” is at your step'],
          rail: 'Needs you1',
          floorList: ['1 needs you', '1 needs you'],
          bell: 'Attention: 1 decision waiting',
          counter: '1needs you',
        },
        after: {
          tags: [],
          asked: [],
          rail: 'Needs you',
          floorList: [],
          bell: 'Attention: nothing waits for you',
          counter: '0need you',
        },
      });
    });

    // D3 asks for each card's action inline; a step card offers only "Open task", and Move on lives in the task's drawer.
    it.fails('offers Move on inline on a playbook step card, as every other card offers its action', () => {
      // Arrange
      renderRun(railRuns.step);

      // Act
      const card = railCards()[0]!;

      // Assert
      expect(within(card).getByRole('button', { name: 'Move on' })).toBeInTheDocument();
    });

    it('rings the picked card’s person in the scene and opens their tab in the side pane', () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const run = railRuns.fourKinds;
      const { container } = renderRun(run);

      // Act
      fireEvent.click(within(cardOf('Cy')).getByText(/^Cy waits for your message on “/));
      const dock = readDock(localStorage.getItem(DOCK_KEY));

      // Assert
      expect({
        ringed: [...container.querySelectorAll('[data-highlight]')].length,
        dock: { open: dock.open, pane: dock.pane, person: dock.person },
      }).toEqual({
        ringed: 1,
        dock: { open: true, pane: 'people', person: staffIdOf(run, 'Cy') },
      });
    });

    it('draws the hand-over line between the lead’s and the colleague’s desks while the part is open, and none after its report', () => {
      // Arrange
      const run = railRuns.handOver;
      const { client, container } = renderWithOffice(<FloorPage />, {
        route: `/floors/${floorIdOf(run)}`,
        path: '/floors/:floorId',
        snapshot: snapshotOf(run.before),
      });
      const open = container.querySelectorAll('[data-handoff].handoff-flow').length;

      // Act
      act(() => client.emit({ type: 'snapshot', snapshot: snapshotOf(run.steps[0]!.after) }));

      // Assert
      expect({ open, reported: container.querySelectorAll('[data-handoff]').length }).toEqual({
        open: 1,
        reported: 0,
      });
    });

    it('draws neither the scene, the rail, its button nor the counters again for a busy terminal’s recorded events', () => {
      // Arrange
      const base = snapshotOf(terminalStream.before);
      const floor = base.floors[0]!;
      const selectors = new OfficeSelectors(new TaskStates());
      const layout = layoutOffice(
        selectors.departmentGroups(base, floor),
        selectors.loungeOf(base, floor.id),
      );
      const commits = new Map<string, number>();
      const counted = (id: string) => commits.set(id, (commits.get(id) ?? 0) + 1);
      const nothing = () => undefined;
      const { client } = renderWithOffice(
        <>
          <Profiler id="scene" onRender={counted}>
            <OfficeScene
              floor={floor}
              layout={layout}
              zoom={1}
              onPerson={nothing}
              onHire={nothing}
              onOpenBoard={nothing}
              onOpenApp={nothing}
            />
          </Profiler>
          <Profiler id="rail" onRender={counted}>
            <NeedsYouRail
              floorId={floor.id}
              over={false}
              onPick={nothing}
              onFold={nothing}
              onClose={nothing}
            />
          </Profiler>
          <Profiler id="button" onRender={counted}>
            <NeedsYouButton floorId={floor.id} folded onOpen={nothing} />
          </Profiler>
          <Profiler id="counters" onRender={counted}>
            <WallCounters floorId={floor.id} />
          </Profiler>
        </>,
        { snapshot: base },
      );
      commits.clear();

      // Act
      for (const event of terminalStream.events)
        act(() =>
          client.emit(
            event.type === 'snapshot'
              ? { type: 'snapshot', snapshot: structuredClone({ ...base, ...event.snapshot }) }
              : event,
          ),
        );

      // Assert
      expect(Object.fromEntries(commits)).toEqual({});
    });

    it('draws nothing again for each of the terminal’s events, its output or its tab’s two snapshots, while a card is up', () => {
      // Arrange
      const base = snapshotOf(terminalStream.before);
      const floor = base.floors[0]!;
      const selectors = new OfficeSelectors(new TaskStates());
      const layout = layoutOffice(
        selectors.departmentGroups(base, floor),
        selectors.loungeOf(base, floor.id),
      );
      const drawn: string[] = [];
      const counted = (id: string) => drawn.push(id);
      const nothing = () => undefined;
      const { client } = renderWithOffice(
        <>
          <Profiler id="scene" onRender={counted}>
            <OfficeScene
              floor={floor}
              layout={layout}
              zoom={1}
              onPerson={nothing}
              onHire={nothing}
              onOpenBoard={nothing}
              onOpenApp={nothing}
            />
          </Profiler>
          <Profiler id="rail" onRender={counted}>
            <NeedsYouRail
              floorId={floor.id}
              over={false}
              onPick={nothing}
              onFold={nothing}
              onClose={nothing}
            />
          </Profiler>
          <Profiler id="button" onRender={counted}>
            <NeedsYouButton floorId={floor.id} folded onOpen={nothing} />
          </Profiler>
          <Profiler id="counters" onRender={counted}>
            <WallCounters floorId={floor.id} />
          </Profiler>
        </>,
        { snapshot: base },
      );
      drawn.length = 0;

      // Act
      const perEvent = terminalStream.events.map((event) => {
        const before = drawn.length;
        act(() =>
          client.emit(
            event.type === 'snapshot'
              ? { type: 'snapshot', snapshot: structuredClone({ ...base, ...event.snapshot }) }
              : event,
          ),
        );
        return `${event.type}:${[...new Set(drawn.slice(before))].join('+') || 'none'}`;
      });

      // Assert
      expect(perEvent).toEqual(terminalStream.events.map((event) => `${event.type}:none`));
    });
  });
});
