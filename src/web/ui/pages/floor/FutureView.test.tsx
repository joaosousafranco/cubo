import { act, createEvent, fireEvent, screen, within } from '@testing-library/react';
import type { TFunction } from 'i18next';

import type { OfficeSnapshot } from '#shared/contract/OfficeSnapshot';
import type { PlanItem } from '#shared/kernel/AgentActivity';

import { departmentGroups, loungeOf } from '../../../domain/models/Selectors';
import { aFloor, aPerson, aSnapshot, aTask, NOW } from '../../../test/fixtures';
import { renderWithOffice } from '../../../test/renderWithOffice';
import { Popover, PopoverContent } from '../../components/primitives/popover';
import { SurfaceLook } from '../../components/primitives/surface-look';
import i18n from '../../i18n/i18n';
import { FloorPage } from './FloorPage';
import { HOME } from './FutureMotion';
import { bubbleWords } from './FuturePanels';
import { FutureView } from './FutureView';

const LOOK_KEY = 'cubo.floorLook';

const plan = (...statuses: PlanItem['status'][]): PlanItem[] =>
  statuses.map((status, index) => ({ content: `Step ${index + 1}`, status, priority: 'medium' }));

const DEPARTMENTS = [
  { id: 'dep-1', name: 'Engineering', color: 'violet' as const, defaultAgentTypeId: 'software-engineer' },
  { id: 'dep-2', name: 'Quality', color: 'emerald' as const },
];

const FLOOR = aFloor({ departments: DEPARTMENTS, lead: { staffId: 'staff-1', since: NOW } });

const PEOPLE = [
  aPerson({ id: 'staff-1', name: 'Ada' }),
  aPerson({ id: 'staff-2', name: 'Grace' }),
  aPerson({ id: 'staff-3', name: 'Linus' }),
  aPerson({ id: 'staff-4', name: 'Barbara', releaseAt: new Date(Date.now() + 20 * 3_600_000).toISOString() }),
  aPerson({ id: 'staff-5', name: 'Ken' }),
  aPerson({ id: 'staff-6', name: 'Dennis' }),
  aPerson({ id: 'staff-7', name: 'Margaret' }),
];

const ADA_TASK = aTask({ doing: 'typing', plan: plan('completed', 'in_progress', 'pending') });
const GRACE_TASK = aTask({ id: 'task-2', staffId: 'staff-2', title: 'Write the tests', parentTaskId: 'task-1' });
const LINUS_TASK = aTask({
  id: 'task-3',
  staffId: 'staff-3',
  title: 'Clean the cache',
  status: 'waiting',
  pendingPermission: { id: 'perm-1', title: 'Run rm', options: [], requestedAt: NOW },
});
const KEN_TASK = aTask({ id: 'task-4', staffId: 'staff-5', title: 'Broken build', status: 'failed' });
const DENNIS_TASK = aTask({
  id: 'task-5',
  staffId: 'staff-6',
  title: 'Ship v2',
  status: 'idle',
  plan: plan('completed', 'completed', 'completed', ...Array.from({ length: 7 }, () => 'pending' as const)),
});
const MARGARET_TASK = aTask({ id: 'task-6', staffId: 'staff-7', title: 'Later', status: 'queued' });

const SNAPSHOT = aSnapshot({
  floors: [FLOOR],
  staff: PEOPLE,
  tasks: [ADA_TASK, GRACE_TASK, LINUS_TASK, KEN_TASK, DENNIS_TASK, MARGARET_TASK],
});

const only = (...tasks: OfficeSnapshot['tasks']) => ({ ...SNAPSHOT, tasks });

function renderFuture(snapshot: OfficeSnapshot = SNAPSHOT) {
  const onPerson = vi.fn();
  const onOpenBoard = vi.fn();
  const floor = snapshot.floors[0]!;
  const rendered = renderWithOffice(
    <>
      <SurfaceLook.Provider value="future">
        <FutureView
          floor={floor}
          groups={departmentGroups(snapshot, floor)}
          lounge={loungeOf(snapshot, floor.id)}
          onPerson={onPerson}
          onOpenBoard={onOpenBoard}
        />
      </SurfaceLook.Provider>
      <Popover open>
        <PopoverContent>The header’s own popover</PopoverContent>
      </Popover>
    </>,
    { snapshot },
  );
  return { ...rendered, onPerson, onOpenBoard };
}

const unit = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) });
const map = () => screen.getByRole('region', { name: 'Future view' });
const view = () => map().querySelector('svg > g')!.getAttribute('transform');
const readout = () => screen.getByRole('region', { name: 'Console' }).querySelector('[data-readout-person]');
const home = `translate(${HOME.x} ${HOME.y}) scale(${HOME.k})`;

/** Lets the system allow motion, or ask for less of it. */
function motion(allowed: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: allowed && query.includes('no-preference') }));
}

/** Frames that run only when asked, so a glide can be played to its end. */
function frames() {
  const queue: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => queue.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => queue.splice(0));
  return {
    pending: () => queue.length,
    run: () => {
      let time = performance.now();
      act(() => {
        for (let frame = 0; frame < 2000 && queue.length > 0; frame++) {
          time += 16;
          queue.shift()!(time);
        }
      });
    },
  };
}

/** Each pointer event 16 ms after the last, so how fast a drag moves does not hang on how fast the test runs. */
let stamp = 0;
const timed = (target: Element, event: Event) => {
  stamp += 16;
  Object.defineProperty(event, 'timeStamp', { value: stamp });
  return fireEvent(target, event);
};
const press = (target: Element, at: { x: number; y: number }, id = 1, pointerType = 'mouse', button = 0) =>
  timed(target, createEvent.pointerDown(target, { pointerId: id, pointerType, button, clientX: at.x, clientY: at.y }));
const move = (target: Element, at: { x: number; y: number }, id = 1) =>
  timed(target, createEvent.pointerMove(target, { pointerId: id, clientX: at.x, clientY: at.y }));
const lift = (target: Element, id = 1) => fireEvent.pointerUp(target, { pointerId: id });

describe('FutureView', () => {
  beforeEach(() => motion(false));
  afterEach(() => vi.unstubAllGlobals());

  describe('the base', () => {
    it('draws a pad for each department and the lounge, and stands each person on theirs', () => {
      // Act
      renderFuture();

      // Assert
      expect({
        zones: ['Engineering', 'Quality', 'Lounge'].map((name) => screen.queryByRole('group', { name }) !== null),
        engineering: within(screen.getByRole('group', { name: 'Engineering' })).getAllByRole('button').length,
        lounge: within(screen.getByRole('group', { name: 'Lounge' })).getAllByRole('button').length,
        hire: screen.getAllByRole('button', { name: /^Hire: / }).map((spot) => spot.getAttribute('aria-label')),
        empty: screen.queryByText('Everyone has work.'),
      }).toEqual({
        zones: [true, true, true],
        engineering: 7,
        lounge: 1,
        hire: ['Hire: Engineering', 'Hire: Quality'],
        empty: null,
      });
    });

    it('reads each person out by name, lead, state, what they do, their task line and when they leave', () => {
      // Act
      renderFuture();

      // Assert
      expect(
        ['Ada', 'Grace', 'Linus', 'Barbara', 'Ken', 'Dennis', 'Margaret'].map((name) =>
          unit(name).getAttribute('aria-label'),
        ),
      ).toEqual([
        'Ada, Floor director, Working, typing, Fix the VAT rounding',
        'Grace, Working, thinking, Ada',
        'Linus, Needs you, Clean the cache',
        expect.stringMatching(/^Barbara, No task, leaves in /),
        'Ken, Failed, Broken build',
        'Dennis, Done, to review, Ship v2',
        'Margaret, Queued or stopped, Later',
      ]);
    });

    it('marks each state with its own sign and colour, never the colour alone, and dims whoever has no task', () => {
      // Act
      renderFuture();

      // Assert
      expect({
        states: ['Ada', 'Grace', 'Linus', 'Barbara', 'Ken', 'Dennis', 'Margaret'].map((name) =>
          unit(name).getAttribute('data-state'),
        ),
        signs: ['Ada', 'Linus', 'Barbara', 'Dennis'].map((name) =>
          unit(name).querySelector('[data-sign]')!.getAttribute('data-sign'),
        ),
        spinning: unit('Ada').querySelector('[data-spin]') !== null && unit('Dennis').querySelector('[data-spin]'),
        complete:
          unit('Dennis').querySelector('[data-complete]') !== null && unit('Ada').querySelector('[data-complete]'),
        beacon: unit('Linus').querySelector('[data-beacon]') !== null && unit('Ada').querySelector('[data-beacon]'),
        glitch: unit('Ken').querySelector('.fx-glitch') !== null,
        legend: within(screen.getByRole('list', { name: 'What each sign means' }))
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      }).toEqual({
        states: ['work', 'work', 'hand', 'free', 'failed', 'done', 'quiet'],
        signs: ['work', 'hand', 'free', 'done'],
        spinning: null,
        complete: null,
        beacon: null,
        glitch: true,
        legend: ['Working', 'Needs you', 'Done, to review', 'Failed', 'Queued or stopped', 'No task'],
      });
    });

    it('signs what each person does the way every look of the floor does, named and with a tooltip', () => {
      // Act
      renderFuture();

      // Assert
      const sign = (name: string) => unit(name).querySelector('[data-sign-kind]');
      expect(
        ['Ada', 'Grace', 'Linus', 'Barbara', 'Ken', 'Dennis', 'Margaret'].map((name) => ({
          kind: sign(name)?.getAttribute('data-sign-kind'),
          name: sign(name)?.getAttribute('aria-label'),
          tooltip: sign(name)?.querySelector('title')?.textContent,
          ring: sign(name)?.querySelector('circle')?.getAttribute('stroke'),
        })),
      ).toEqual([
        { kind: 'typing', name: 'Working, typing', tooltip: 'Working, typing', ring: 'var(--sign-work)' },
        { kind: 'work', name: 'Working, thinking', tooltip: 'Working, thinking', ring: 'var(--sign-work)' },
        { kind: 'hand', name: 'Needs you', tooltip: 'Needs you', ring: 'var(--sign-hand)' },
        { kind: 'free', name: 'No task', tooltip: 'No task', ring: 'var(--sign-free)' },
        { kind: 'failed', name: 'Failed', tooltip: 'Failed', ring: 'var(--sign-failed)' },
        { kind: 'done', name: 'Done, to review', tooltip: 'Done, to review', ring: 'var(--sign-done)' },
        { kind: 'quiet', name: 'Queued or stopped', tooltip: 'Queued or stopped', ring: 'var(--sign-quiet)' },
      ]);
    });

    it('raises each task as a column of light, the lead’s name for a helper, with badges and a bar of the plan', () => {
      // Act
      renderFuture();

      // Assert
      expect({
        ada: unit('Ada').querySelector('[data-holo]')!.textContent,
        grace: unit('Grace').querySelector('[data-holo]')!.textContent,
        barbara: unit('Barbara').querySelector('[data-holo]'),
        lead: unit('Ada').querySelector('[data-lead]') !== null,
        together: ['Ada', 'Grace', 'Linus'].map((name) => unit(name).querySelector('[data-together]') !== null),
        ada_steps: [...unit('Ada').querySelectorAll('[data-step]')].map((step) => step.getAttribute('data-step')),
        dennis_steps: [...unit('Dennis').querySelectorAll('[data-step]')].map((step) => step.getAttribute('data-step')),
        grace_bar: unit('Grace').querySelector('[data-energy]'),
      }).toEqual({
        ada: 'Fix the VAT ro…',
        grace: 'Ada',
        barbara: null,
        lead: true,
        together: [true, true, false],
        ada_steps: ['completed', 'in_progress', 'pending'],
        dennis_steps: ['completed', 'completed', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending'],
        grace_bar: null,
      });
    });

    it('draws no lines between people; pointing at someone quietly lights whoever works with them', () => {
      // Arrange
      renderFuture();
      const kin = () => [...map().querySelectorAll('[data-kin]')].map((each) => each.getAttribute('data-unit'));

      // Act
      fireEvent.pointerEnter(unit('Ada'));
      const fromLead = kin();
      fireEvent.pointerEnter(unit('Grace'));
      const fromHelper = kin();
      fireEvent.pointerEnter(unit('Linus'));
      const alone = kin();

      // Assert
      expect({
        lines: map().querySelectorAll('path[data-link], [data-link]').length,
        fromLead,
        fromHelper,
        alone,
      }).toEqual({ lines: 0, fromLead: ['staff-2'], fromHelper: ['staff-1'], alone: [] });
    });

    it('brings the department pointed at forward, lets the rest recede, and reads it out along the top', () => {
      // Arrange
      renderFuture();
      const zone = (id: string) => map().querySelector(`[data-zone="${id}"]`)!;
      const focus = () => document.querySelector('[data-focus]')?.textContent;

      // Act
      fireEvent.pointerEnter(zone('dep-1'));
      const engineering = {
        lit: zone('dep-1').hasAttribute('data-lit'),
        dim: ['dep-2', 'lounge'].map((id) => zone(id).hasAttribute('data-dim')),
        focus: focus(),
      };
      fireEvent.pointerLeave(zone('dep-1'));
      const left = focus();
      fireEvent.pointerEnter(zone('dep-2'));
      const quality = focus();
      fireEvent.pointerEnter(unit('Ken'));
      const fromPerson = focus();
      fireEvent.pointerLeave(unit('Ken'));

      // Assert
      expect({ engineering, left, quality, fromPerson, after: focus() }).toEqual({
        engineering: {
          lit: true,
          dim: [true, true],
          focus: 'Engineering · 7 people · 2 working · 1 waiting for you',
        },
        left: undefined,
        quality: 'Quality · 0 people',
        fromPerson: 'Engineering · 7 people · 2 working · 1 waiting for you',
        after: undefined,
      });
    });

    it('opens a person’s card on a click, Enter or Space, but not on other keys', () => {
      // Arrange
      const { onPerson } = renderFuture();

      // Act
      fireEvent.click(unit('Ada'));
      fireEvent.keyDown(unit('Grace'), { key: 'Enter' });
      fireEvent.keyDown(unit('Linus'), { key: ' ' });
      fireEvent.keyDown(unit('Ken'), { key: 'a' });

      // Assert
      expect(onPerson.mock.calls.map(([person, anchor]) => [person.name, anchor === unit(person.name)])).toEqual([
        ['Ada', true],
        ['Grace', true],
        ['Linus', true],
      ]);
    });

    it('hires from a free spot by click or Enter, in a dialog that takes the look; the app’s own popover does not', async () => {
      // Arrange
      const { user } = renderFuture();

      // Act
      fireEvent.click(screen.getByRole('button', { name: 'Hire: Engineering' }));
      const first = screen.getByRole('dialog', { name: 'Hire into Engineering' });
      const look = first.getAttribute('data-look');
      await user.keyboard('{Escape}');
      fireEvent.keyDown(screen.getByRole('button', { name: 'Hire: Quality' }), { key: 'Enter' });

      // Assert
      expect({
        look,
        second: screen.getByRole('dialog', { name: 'Hire into Quality' }) !== null,
        header: screen.getByText('The header’s own popover').closest('[data-look]'),
      }).toEqual({ look: 'future', second: true, header: null });
    });

    it('shows the queue on the deck’s own glass', () => {
      // Act
      renderFuture();

      // Assert
      expect(document.querySelector('.fx-queue')!.textContent).toContain('Later');
    });

    it('shows the floor’s whiteboard on the deck and opens the full board from it', () => {
      // Arrange
      const { onOpenBoard } = renderFuture();
      const panel = screen.getByRole('region', { name: 'Whiteboard' });

      // Act
      const columns = within(panel).getAllByRole('listitem').length;
      fireEvent.click(within(panel).getByRole('button', { name: 'Open the whiteboard' }));

      // Assert
      expect({ columns, opened: onOpenBoard.mock.calls.length }).toEqual({ columns: 5, opened: 1 });
    });

    it('counts the next round down among the deck’s readouts, and shows none when there is no round', () => {
      // Arrange
      const nextRunAt = new Date(Date.now() + 5 * 60_000).toISOString();
      const repeat = { instruction: 'Check the inbox', everySeconds: 600, paused: false, runs: 1, nextRunAt };

      // Act
      const { unmount } = renderFuture(only(aTask({ id: 'rep', status: 'idle', title: 'Monitor', repeat })));
      const counting = document.querySelector('[data-readout="round"]')?.textContent;
      unmount();
      renderFuture(only());

      // Assert
      expect({ counting, none: document.querySelector('[data-readout="round"]') }).toEqual({
        counting: expect.stringMatching(/^Next round\d:\d\d$/),
        none: null,
      });
    });
  });

  describe('the panel of who needs you', () => {
    it('lists who needs the user or failed, then who works together, and acts on a row', () => {
      // Arrange
      const { onPerson } = renderFuture();
      const panel = screen.getByRole('region', { name: 'Needs you' });

      // Act
      const rows = within(panel)
        .getAllByRole('button')
        .filter((button) => button.hasAttribute('data-alert'));
      fireEvent.click(rows[0]!);
      fireEvent.pointerEnter(rows[1]!);
      const hovered = readout()!.getAttribute('data-readout-person');
      fireEvent.focus(rows[0]!);

      // Assert
      expect({
        rows: rows.map((row) => [row.getAttribute('data-alert'), row.textContent]),
        links: [...panel.querySelectorAll('[data-link]')].map((row) => row.textContent),
        opened: onPerson.mock.calls.map(([person]) => person.name),
        hovered,
        focused: readout()!.getAttribute('data-readout-person'),
      }).toEqual({
        rows: [
          ['hand', 'LinusNeeds youClean the cache'],
          ['failed', 'KenFailedBroken build'],
        ],
        links: ['Ada hands “Write the tests” to Grace', 'At the table: Ada, Grace, on “Fix the VAT rounding”'],
        opened: ['Linus'],
        hovered: 'staff-5',
        focused: 'staff-3',
      });
    });

    it('folds away and unfolds', async () => {
      // Arrange
      const { user } = renderFuture();
      const panel = screen.getByRole('region', { name: 'Needs you' });

      // Act
      await user.click(within(panel).getByRole('button', { name: 'Fold Needs you' }));
      const folded = panel.querySelector('[hidden]') !== null;
      await user.click(within(panel).getByRole('button', { name: 'Unfold Needs you' }));

      // Assert
      expect({ folded, unfolded: panel.querySelector('[hidden]') }).toEqual({ folded: true, unfolded: null });
    });

    it('says nobody needs the user, or that nobody works together, and is not there with nothing to say', () => {
      // Act
      const clear = renderFuture(only(ADA_TASK, GRACE_TASK));
      const allClear = screen.getByText('Nobody needs you right now.') !== null;
      clear.unmount();
      const alone = renderFuture(only(LINUS_TASK));
      const nobody = screen.getByText('Nobody is handing work over or working at the table right now.') !== null;
      alone.unmount();
      renderFuture(only());

      // Assert
      expect({ allClear, nobody, panel: screen.queryByRole('region', { name: 'Needs you' }) }).toEqual({
        allClear: true,
        nobody: true,
        panel: null,
      });
    });

    it('is picked up by its title bar and flung, nudged from the keyboard, and put back', () => {
      // Arrange
      renderFuture();
      const panel = screen.getByRole('region', { name: 'Needs you' });
      const handle = within(panel).getByRole('button', { name: /^Move Needs you/ });
      const offset = () => panel.style.translate;

      // Act
      press(handle, { x: 10, y: 10 }, 1, 'mouse', 2);
      const ignored = panel.hasAttribute('data-held');
      move(handle, { x: 50, y: 50 });
      const unheld = offset();
      press(handle, { x: 10, y: 10 });
      const held = panel.hasAttribute('data-held');
      move(handle, { x: 40, y: 30 });
      const dragged = offset();
      lift(handle);
      lift(handle);
      fireEvent.keyDown(handle, { key: 'ArrowRight' });
      fireEvent.keyDown(handle, { key: 'ArrowDown' });
      const nudged = offset();
      fireEvent.keyDown(handle, { key: 'x' });
      fireEvent.keyDown(handle, { key: 'Enter' });
      const back = offset();
      fireEvent.keyDown(handle, { key: 'ArrowLeft' });
      fireEvent.keyDown(handle, { key: 'ArrowUp' });
      fireEvent.doubleClick(handle);
      fireEvent.pointerMove(panel, { clientX: 12, clientY: 8 });

      // Assert
      expect({
        ignored,
        unheld,
        held,
        dragged,
        nudged,
        back,
        home: offset(),
        released: panel.hasAttribute('data-held'),
        sheen: [panel.style.getPropertyValue('--sx'), panel.style.getPropertyValue('--sy')],
      }).toEqual({
        ignored: false,
        unheld: '0px',
        held: true,
        dragged: '30px 20px',
        nudged: '54px 44px',
        back: '0px',
        home: '0px',
        released: false,
        sheen: ['12px', '8px'],
      });
    });

    it('glides on after a fling when motion is allowed', () => {
      // Arrange
      motion(true);
      const clock = frames();
      const { unmount } = renderFuture();
      const panel = screen.getByRole('region', { name: 'Needs you' });
      const handle = within(panel).getByRole('button', { name: /^Move Needs you/ });

      // Act
      press(handle, { x: 0, y: 0 });
      move(handle, { x: 30, y: 0 });
      lift(handle);
      const gliding = clock.pending();
      clock.run();
      press(handle, { x: 0, y: 0 });
      move(handle, { x: 30, y: 0 });
      lift(handle);
      unmount();

      // Assert
      expect({ gliding, after: clock.pending() }).toEqual({ gliding: 1, after: 0 });
    });
  });

  describe('the console', () => {
    it('reads out whoever needs the user first, with what they ask', () => {
      // Act
      renderFuture();

      // Assert
      expect(readout()!.textContent).toBe('LinusLinusSoftware EngineerNeeds youClean the cacheapprove: Run rm');
    });

    it('reads out whoever is pointed at: their state, what they do, their task line, plan and when they leave', () => {
      // Arrange
      renderFuture();
      const read = (name: string) => {
        fireEvent.pointerEnter(unit(name));
        return readout()!.textContent;
      };

      // Act
      const ada = read('Ada');
      const crown = within(readout() as HTMLElement).queryByLabelText('Floor director') !== null;
      const steps = [...readout()!.querySelectorAll('[data-step]')].map((step) => step.getAttribute('data-step'));
      const grace = read('Grace');
      const barbara = read('Barbara');
      fireEvent.focus(unit('Dennis'));

      // Assert
      expect({ ada, crown, steps, grace, barbara, dennis: readout()!.textContent }).toEqual({
        ada: 'AdaAdaSoftware EngineerWorking·typingFix the VAT roundingStep 21/3',
        crown: true,
        steps: ['completed', 'in_progress', 'pending'],
        grace: 'GraceGraceSoftware EngineerWorking·thinkingAdathinking…',
        barbara: expect.stringMatching(/^BarbaraBarbaraSoftware EngineerNo taskWithout work · leaves in /),
        dennis: 'DennisDennisSoftware EngineerDone, to reviewShip v2done3/10',
      });
    });

    it('follows the person in the side pane, finds them on the base and hires into their department', async () => {
      // Arrange
      const { user, onPerson } = renderFuture();
      const console = screen.getByRole('region', { name: 'Console' });
      await user.keyboard('{Escape}');

      // Act
      fireEvent.click(within(console).getByRole('button', { name: 'Open in the side pane' }));
      const before = view();
      fireEvent.click(within(console).getByRole('button', { name: 'Find on the base' }));
      const found = view();
      fireEvent.click(within(console).getByRole('button', { name: 'Hire' }));

      // Assert
      expect({
        opened: onPerson.mock.calls.map(([person]) => person.name),
        moved: found !== before,
        hire: screen.getByRole('dialog', { name: 'Hire into Engineering' }) !== null,
      }).toEqual({ opened: ['Linus'], moved: true, hire: true });
    });

    it('reads out whoever works when nobody needs the user, else the first on the base, else asks to point at someone', () => {
      // Act
      const working = renderFuture(only(ADA_TASK, GRACE_TASK));
      const first = readout()!.getAttribute('data-readout-person');
      working.unmount();
      const resting = renderFuture({ ...SNAPSHOT, staff: [PEOPLE[3]!], tasks: [] });
      const lounging = readout()!.getAttribute('data-readout-person');
      resting.unmount();
      renderFuture({ ...SNAPSHOT, staff: [], tasks: [] });

      // Assert
      expect({
        first,
        lounging,
        hint: screen.getByText('Point at someone on the base to read them out here.') !== null,
        commands: screen.queryByRole('button', { name: 'Open in the side pane' }),
        lounge: screen.getByText('Everyone has work.') !== null,
      }).toEqual({ first: 'staff-1', lounging: 'staff-4', hint: true, commands: null, lounge: true });
    });

    it('zooms within its limits and fits the base again', () => {
      // Arrange
      renderFuture();
      const zoomIn = screen.getByRole('button', { name: 'Zoom in' });
      const zoomOut = screen.getByRole('button', { name: 'Zoom out' });

      // Act
      let clicks = 0;
      while (!zoomIn.hasAttribute('disabled') && clicks < 20) {
        fireEvent.click(zoomIn);
        clicks++;
      }
      const most = view();
      fireEvent.click(screen.getByRole('button', { name: 'Reset zoom' }));
      const fitted = view();
      while (!zoomOut.hasAttribute('disabled') && clicks < 40) {
        fireEvent.click(zoomOut);
        clicks++;
      }

      // Assert
      expect({ most: most?.endsWith('scale(3)'), fitted, least: view()?.endsWith('scale(0.5)') }).toEqual({
        most: true,
        fitted: home,
        least: true,
      });
    });

    it('centres the base on a point of the minimap, once the minimap is laid out', () => {
      // Arrange
      renderFuture();
      const minimap = document.querySelector<SVGSVGElement>('.fx-minimap')!;

      // Act
      fireEvent.click(minimap, { clientX: 36, clientY: 45 });
      const unlaid = view();
      vi.spyOn(minimap, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ width: 144, height: 90 }));
      fireEvent.click(minimap, { clientX: 36, clientY: 45 });

      // Assert
      expect({ unlaid, centred: view() }).toEqual({
        unlaid: home,
        centred: expect.not.stringMatching(/^translate\(57/),
      });
    });
  });

  describe('moving the base', () => {
    it('drags the base, and a click that ends a drag belongs to the drag', () => {
      // Arrange
      const { onPerson } = renderFuture();

      // Act
      press(map(), { x: 100, y: 100 });
      move(map(), { x: 102, y: 101 });
      const still = view();
      move(map(), { x: 160, y: 130 });
      const dragged = view();
      lift(map());
      fireEvent.click(unit('Ada'));
      fireEvent.click(unit('Ada'));

      // Assert
      expect({ still, moved: dragged !== home, opened: onPerson.mock.calls.length }).toEqual({
        still: home,
        moved: true,
        opened: 1,
      });
    });

    it('ignores a press of another button and a pointer it never saw go down', () => {
      // Arrange
      renderFuture();

      // Act
      press(map(), { x: 100, y: 100 }, 1, 'mouse', 2);
      move(map(), { x: 200, y: 200 });
      move(map(), { x: 200, y: 200 }, 7);

      // Assert
      expect(view()).toBe(home);
    });

    it('glides on after a fling when motion is allowed, and stops when grabbed again', () => {
      // Arrange
      motion(true);
      const clock = frames();
      renderFuture();

      // Act
      press(map(), { x: 100, y: 100 });
      move(map(), { x: 180, y: 100 });
      lift(map());
      const flung = view();
      const gliding = clock.pending();
      press(map(), { x: 100, y: 100 });
      const caught = clock.pending();
      move(map(), { x: 140, y: 100 });
      lift(map());
      clock.run();
      const moved = view() !== flung;
      press(map(), { x: 100, y: 100 });
      move(map(), { x: 140, y: 100 });
      move(map(), { x: 100, y: 100 });
      lift(map());
      clock.run();

      // Assert
      expect({ gliding, caught, rested: clock.pending(), moved }).toEqual({
        gliding: 1,
        caught: 0,
        rested: 0,
        moved: true,
      });
    });

    it('zooms with a pinch of two fingers', () => {
      // Arrange
      renderFuture();

      // Act
      press(map(), { x: 100, y: 100 }, 1, 'touch');
      press(map(), { x: 200, y: 100 }, 2, 'touch');
      move(map(), { x: 300, y: 100 }, 2);
      const pinched = view();
      press(map(), { x: 400, y: 100 }, 3, 'touch');
      lift(map(), 3);
      lift(map(), 2);
      move(map(), { x: 50, y: 50 }, 1);

      // Assert
      expect({ zoomed: pinched !== home, after: view() }).toEqual({ zoomed: true, after: pinched });
    });

    it('zooms with the wheel', () => {
      // Arrange
      renderFuture();

      // Act
      fireEvent.wheel(map(), { deltaY: -400 });

      // Assert
      expect(view()).not.toBe(home);
    });

    it('moves and zooms from the keyboard, and leaves keys on a person to them', () => {
      // Arrange
      renderFuture();
      const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-'];

      // Act
      const views = keys.map((key) => {
        const before = view();
        fireEvent.keyDown(map(), { key });
        return view() !== before;
      });
      fireEvent.keyDown(map(), { key: '0' });
      const reset = view();
      fireEvent.keyDown(map(), { key: 'x' });
      fireEvent.keyDown(unit('Ada'), { key: 'ArrowLeft' });

      // Assert
      expect({ views, reset, after: view() }).toEqual({ views: keys.map(() => true), reset: home, after: home });
    });

    it('trails light behind the pointer over the glass when motion is allowed, and motes rise from busy buildings', () => {
      // Arrange
      motion(true);
      renderFuture();
      const stage = document.querySelector<HTMLElement>('.fx-stage')!;

      // Act
      fireEvent.pointerMove(map(), { clientX: 40, clientY: 30 });
      const touched = {
        at: [stage.style.getPropertyValue('--tx'), stage.style.getPropertyValue('--ty')],
        on: stage.hasAttribute('data-touch'),
      };
      fireEvent.pointerLeave(map());

      // Assert
      expect({
        dots: document.querySelectorAll('.fx-trail > span').length,
        motes: document.querySelectorAll('[data-mote]').length,
        touched,
        left: stage.hasAttribute('data-touch'),
      }).toEqual({ dots: 6, motes: 4, touched: { at: ['40px', '30px'], on: true }, left: false });
    });

    it('keeps still when the system asks for less motion', () => {
      // Act
      renderFuture();

      // Assert
      expect({
        dots: document.querySelectorAll('.fx-trail > span').length,
        motes: document.querySelectorAll('[data-mote]').length,
      }).toEqual({ dots: 0, motes: 0 });
    });
  });

  describe('the visitors at the door', () => {
    it('shows them as a readout only while someone is there, which opens who they are in the look', async () => {
      // Arrange
      const visitor = { sessionId: 'outside-1', floorId: 'floor-1', harnessId: 'claude-code', canMoveIn: false };
      const { user, client } = renderFuture({ ...SNAPSHOT, visitors: [visitor] });

      // Act
      await user.click(screen.getByRole('button', { name: '1 visitor at the door: see who and move them in' }));
      const list = screen.getByRole('list', { name: 'At the door' });

      // Assert
      expect({
        looked: client.commands.some((command) => command.name === 'visitors.look'),
        visitor: within(list).getByRole('listitem').getAttribute('aria-label'),
        look: list.closest('[data-look]')?.getAttribute('data-look'),
      }).toEqual({ looked: true, visitor: 'A session with no title', look: 'future' });
    });

    it('shows no readout while nobody is there', () => {
      // Act
      renderFuture();

      // Assert
      expect(document.querySelector('[data-readout="visitors"]')).toBeNull();
    });
  });

  // A fixed now: one read when the cases are collected and another when they run drift apart on a loaded machine.
  const bubbleNow = Date.parse('2026-12-11T10:00:00.000Z');

  it.each([
    [{ tone: 'work', says: 'step', step: 'Write it' } as const, 'Write it'],
    [{ tone: 'work', says: 'operation', operation: 'npm test' } as const, 'npm test'],
    [
      { tone: 'work', says: 'nextRound', at: new Date(bubbleNow + 5 * 60_000).toISOString() } as const,
      'next round in 5 min',
    ],
    [{ tone: 'work', says: 'waitingFor', who: 'Grace' } as const, 'waiting for Grace'],
    [{ tone: 'hand', says: 'approve', title: 'Run rm' } as const, 'approve: Run rm'],
    [{ tone: 'done', says: 'done' } as const, 'done'],
  ])('words a bubble %j as “%s”', (bubble, words) => {
    // Arrange
    const t: TFunction = i18n.getFixedT('en');

    // Act
    const said = bubbleWords(bubble, t, bubbleNow);

    // Assert
    expect(said).toBe(words);
  });
});

describe('FloorPage in the Future look', () => {
  const route = { route: '/floors/floor-1', path: '/floors/:floorId' };

  it('switches to the Future look, remembers it, and leaves the plain queue and visitors out', async () => {
    // Arrange
    const visitor = { sessionId: 'outside-1', floorId: 'floor-1', harnessId: 'claude-code', canMoveIn: false };
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: { ...SNAPSHOT, visitors: [visitor] } });
    const plain = screen.queryByRole('complementary', { name: 'Queue' }) !== null;

    // Act
    await user.click(screen.getByRole('radio', { name: 'Future' }));

    // Assert
    expect({
      plain,
      future: screen.queryByRole('region', { name: 'Future view' }) !== null,
      stored: localStorage.getItem(LOOK_KEY),
      queues: document.querySelectorAll('aside[aria-label="Queue"]').length,
      chip: screen.queryByRole('button', { name: 'Visitors 1' }),
    }).toEqual({ plain: true, future: true, stored: 'future', queues: 1, chip: null });
  });

  it('opens the floor’s whiteboard over the deck from its panel', async () => {
    // Arrange
    const { user } = renderWithOffice(<FloorPage />, { ...route, snapshot: SNAPSHOT });
    await user.click(screen.getByRole('radio', { name: 'Future' }));
    const panel = screen.getByRole('region', { name: 'Whiteboard' });

    // Act
    await user.click(within(panel).getByRole('button', { name: 'Open the whiteboard' }));

    // Assert
    expect(screen.getByRole('dialog', { name: 'Whiteboard' }).isConnected).toBe(true);
  });

  it('opens on the office when the look kept is not one it knows', () => {
    // Arrange
    localStorage.setItem(LOOK_KEY, 'radar');

    // Act
    renderWithOffice(<FloorPage />, { ...route, snapshot: SNAPSHOT });

    // Assert
    expect(screen.queryByRole('region', { name: 'Future view' })).toBeNull();
  });

  it.each([
    ['an interview to hold', aFloor({ interview: { state: 'pending' } })],
    ['no departments yet', aFloor({ departments: [] })],
  ])('keeps the plain queue on a floor with %s', (_, floor) => {
    // Arrange
    localStorage.setItem(LOOK_KEY, 'future');

    // Act
    renderWithOffice(<FloorPage />, { ...route, snapshot: { ...SNAPSHOT, floors: [floor] } });

    // Assert
    expect(document.querySelector('.fx-queue')).toBeNull();
  });
});
