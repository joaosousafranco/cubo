import type { AppView, RuleView } from '@cubo/contract/contract/OfficeSnapshot';
import { Fail, Ok } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen } from '@testing-library/react';
import { toast } from 'sonner';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anApp, aRule, aSnapshot, NOW } from '../../../../test/fixtures';
import { eventually, flushPromises } from '../../../../test/flush';
import { APP_HEIGHTS_KEY } from '../../../../test/kept-keys';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import i18n from '../../i18n/i18n';
import { Toaster } from '../primitives/sonner';
import type { AppPlace } from './AppHeights';
import { AppPage } from './AppPage';
import { useOpenApp } from './useOpenApp';

function Opened({ app, place }: { app: AppView; place: AppPlace }) {
  return <AppPage open={useOpenApp(app)} floorId="floor-1" place={place} />;
}

const WINDOW_HEIGHT = window.innerHeight;

function renderPage(
  place: AppPlace = 'dialog',
  app: AppView = anApp(),
  scrolls = false,
  rules: readonly RuleView[] = [],
) {
  const client = new FakeOfficeClient();
  client.commandResults['apps.page'] = Ok('<p>board</p>');
  const page = <Opened app={app} place={place} />;
  const rendered = renderWithOffice(
    scrolls ? <div style={{ overflowY: 'auto' }}>{page}</div> : page,
    {
      client,
      route: '/floors/floor-1',
      snapshot: aSnapshot({ apps: [app], rules }),
    },
  );
  return { ...rendered, client };
}

async function handleAndFrame() {
  const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
  const handle = screen.getByRole('separator', { name: 'Resize the app' });
  return { frame, handle, now: () => [handle.getAttribute('aria-valuenow'), frame.style.height] };
}

const kept = () => JSON.parse(localStorage.getItem(APP_HEIGHTS_KEY) ?? 'null');

/** Frames the drag asks for, run when the test says. */
function frames() {
  const asked: FrameRequestCallback[] = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => asked.push(callback));
  const cancelled = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
  const inView = vi.fn();
  Element.prototype.scrollIntoView = inView;
  const run = (count = Number.POSITIVE_INFINITY) =>
    act(() => {
      for (let ran = 0; ran < count && asked.length > 0; ran += 1) asked.shift()!(0);
    });
  return { run, pending: () => asked.length, cancelled, inView };
}

describe('AppPage', () => {
  afterEach(() => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: WINDOW_HEIGHT });
    vi.restoreAllMocks();
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });

  describe('Render', () => {
    it('opens at the place’s usual height, between the least and the window’s height', async () => {
      // Act
      renderPage('dock');
      const { handle, now } = await handleAndFrame();

      // Assert
      expect({
        now: now(),
        min: handle.getAttribute('aria-valuemin'),
        max: handle.getAttribute('aria-valuemax'),
        orientation: handle.getAttribute('aria-orientation'),
        hint: handle.getAttribute('title'),
        grip: handle.querySelector('[data-grip]')?.classList.contains('bg-muted-foreground/80'),
        keepsItsHeight: handle.classList.contains('shrink-0'),
      }).toEqual({
        now: ['448', '448px'],
        min: '384',
        max: String(WINDOW_HEIGHT),
        orientation: 'horizontal',
        hint: 'Drag, or use the arrow keys, to resize the app; double-click for its usual height',
        grip: true,
        keepsItsHeight: true,
      });
    });
  });

  describe('Behavior', () => {
    it('takes the height it is dragged to, within the bounds, covering the page while it is dragged', async () => {
      // Arrange
      renderPage();
      const { handle, now } = await handleAndFrame();
      const covered = () => document.querySelector('div[aria-hidden].absolute') !== null;
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      const writes = () => setItem.mock.calls.filter(([key]) => key === APP_HEIGHTS_KEY).length;

      // Act
      fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
      const whileDragging = covered();
      fireEvent.pointerMove(handle, { clientY: 300 });
      const dragged = now();
      fireEvent.pointerMove(handle, { clientY: 5000 });
      const tallest = now();
      fireEvent.pointerMove(handle, { clientY: -5000 });
      const least = now();
      fireEvent.pointerMove(handle, { clientY: 200 });
      const writtenWhileDragging = writes();
      fireEvent.pointerUp(handle);
      const writtenOnce = writes();
      const afterDrag = covered();
      fireEvent.pointerMove(handle, { clientY: 600 });

      // Assert
      expect({
        whileDragging,
        dragged,
        tallest,
        least,
        afterDrag,
        end: now(),
        kept: kept(),
        writes: [writtenWhileDragging, writtenOnce],
      }).toEqual({
        whileDragging: true,
        dragged: ['584', '584px'],
        tallest: [String(WINDOW_HEIGHT), `${WINDOW_HEIGHT}px`],
        least: ['384', '384px'],
        afterDrag: false,
        end: ['484', '484px'],
        kept: { 'dialog:app-1': 484 },
        writes: [0, 1],
      });
    });

    it('grows on while held at the bottom of what scrolls, keeping the handle in view, up to the most', async () => {
      // Arrange
      renderPage('dialog', anApp(), true);
      const { handle, now } = await handleAndFrame();
      const scroller = handle.closest<HTMLElement>('[style]')!;
      vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(
        DOMRect.fromRect({ y: 0, height: 500 }),
      );
      const frame = frames();

      // Act
      fireEvent.pointerDown(handle, { clientY: 300, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientY: 480 });
      const atEdge = now();
      frame.run(1);
      const pushed = now();
      frame.run();
      const most = now();
      fireEvent.pointerUp(handle);

      // Assert
      expect({
        atEdge,
        pushed,
        most,
        inView: frame.inView.mock.calls.at(-1),
        kept: kept(),
      }).toEqual({
        atEdge: ['564', '564px'],
        pushed: ['580', '580px'],
        most: [String(WINDOW_HEIGHT), `${WINDOW_HEIGHT}px`],
        inView: [{ block: 'nearest' }],
        kept: { 'dialog:app-1': WINDOW_HEIGHT },
      });
    });

    it('grows on at the bottom of the window when nothing scrolls, and stops when the pointer leaves it', async () => {
      // Arrange
      renderPage();
      const { handle, now } = await handleAndFrame();
      const frame = frames();

      // Act
      fireEvent.pointerDown(handle, { clientY: 400, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientY: WINDOW_HEIGHT - 10 });
      fireEvent.pointerMove(handle, { clientY: WINDOW_HEIGHT - 5 });
      const asked = frame.pending();
      frame.run(1);
      fireEvent.pointerMove(handle, { clientY: 500 });
      frame.run();
      const left = now();
      fireEvent.pointerMove(handle, { clientY: WINDOW_HEIGHT });
      fireEvent.pointerUp(handle);

      // Assert
      expect({
        asked,
        left,
        waiting: frame.pending(),
        cancelled: frame.cancelled.mock.calls.length,
      }).toEqual({
        asked: 1,
        left: ['500', '500px'],
        waiting: 1,
        cancelled: 1,
      });
    });

    it('stops dragging when the pointer is cancelled, keeping the height it was dragged to, and nothing for a press', async () => {
      // Arrange
      renderPage();
      const { handle, now } = await handleAndFrame();

      // Act
      fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
      fireEvent.pointerUp(handle);
      const pressed = kept();
      fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
      fireEvent.pointerMove(handle, { clientY: 150 });
      fireEvent.pointerCancel(handle);
      fireEvent.pointerMove(handle, { clientY: 300 });

      // Assert
      expect({
        pressed,
        now: now(),
        kept: kept(),
        covered: document.querySelector('div[aria-hidden].absolute'),
      }).toEqual({
        pressed: null,
        now: ['434', '434px'],
        kept: { 'dialog:app-1': 434 },
        covered: null,
      });
    });

    it('is stepped with the arrow keys, and goes to the least and the most with Home and End', async () => {
      // Arrange
      renderPage();
      const { handle, now } = await handleAndFrame();
      const press = (key: string) => {
        fireEvent.keyDown(handle, { key });
        return now()[0];
      };

      // Act
      const steps = [
        press('ArrowDown'),
        press('ArrowDown'),
        press('ArrowUp'),
        press('End'),
        press('Enter'),
      ];
      const back = [press('Home'), press('ArrowUp')];

      // Assert
      expect({ steps, back }).toEqual({
        steps: ['416', '448', '416', String(WINDOW_HEIGHT), String(WINDOW_HEIGHT)],
        back: ['384', '384'],
      });
    });

    it('opens an app at the height kept for it in that place, and another place or app at its own', async () => {
      // Arrange
      localStorage.setItem(
        APP_HEIGHTS_KEY,
        JSON.stringify({ 'dialog:app-1': 600, 'dock:app-2': 500 }),
      );

      // Act
      const dialog = renderPage('dialog');
      const inDialog = (await handleAndFrame()).now();
      dialog.unmount();
      const dock = renderPage('dock');
      const inDock = (await handleAndFrame()).now();
      dock.unmount();

      // Assert
      expect({ inDialog, inDock }).toEqual({
        inDialog: ['600', '600px'],
        inDock: ['448', '448px'],
      });
    });

    it('goes back to the usual height on a double-click, forgetting the one kept', async () => {
      // Arrange
      localStorage.setItem(
        APP_HEIGHTS_KEY,
        JSON.stringify({ 'dialog:app-1': 600, 'dock:app-1': 700 }),
      );
      renderPage('dialog');
      const { handle, now } = await handleAndFrame();

      // Act
      fireEvent.doubleClick(handle);

      // Assert
      expect({ now: now(), kept: kept() }).toEqual({
        now: ['384', '384px'],
        kept: { 'dock:app-1': 700 },
      });
    });

    it('fits a kept height into a window made shorter', async () => {
      // Arrange
      localStorage.setItem(APP_HEIGHTS_KEY, JSON.stringify({ 'dialog:app-1': 700 }));
      renderPage('dialog');
      const { handle, now } = await handleAndFrame();

      // Act
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 500 });
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });

      // Assert
      expect({ now: now(), max: handle.getAttribute('aria-valuemax') }).toEqual({
        now: ['500', '500px'],
        max: '500',
      });
    });
  });

  describe('in the room its screen leaves it', () => {
    /** The height of the screen the page shares with its commands: jsdom measures nothing of its own. */
    const screenOfHeight = (height: number) =>
      vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(height);

    const slider = async (place: AppPlace) => {
      renderPage(place);
      const { handle, now } = await handleAndFrame();
      const range = () => [
        handle.getAttribute('aria-valuemin'),
        handle.getAttribute('aria-valuemax'),
      ];
      return { handle, now, range };
    };

    it('takes from the commands, once the person chooses, all but about one row', async () => {
      // Arrange
      screenOfHeight(600);
      const { handle, now, range } = await slider('dialog');
      const page = handle.parentElement!;
      const opened = { now: now(), range: range(), chosen: page.hasAttribute('data-chosen') };

      // Act
      fireEvent.keyDown(handle, { key: 'End' });

      // Assert
      expect({
        opened,
        now: now(),
        chosen: page.hasAttribute('data-chosen'),
        kept: kept(),
      }).toEqual({
        opened: { now: ['384', '384px'], range: ['384', '488'], chosen: false },
        now: ['488', '488px'],
        chosen: true,
        kept: { 'dialog:app-1': 488 },
      });
    });

    it('keeps the commands their row in the reader’s text size', async () => {
      // Arrange
      screenOfHeight(600);
      document.documentElement.style.fontSize = '20px';

      // Act
      const { range } = await slider('dialog');
      document.documentElement.style.fontSize = '';

      // Assert
      expect(range()).toEqual(['369', '460']);
    });

    it('leaves the gap between the page and its commands out of its room', async () => {
      // Arrange
      screenOfHeight(600);
      const styles = document.head.appendChild(document.createElement('style'));
      styles.textContent = 'div { row-gap: 12px; }';

      // Act
      const { range } = await slider('dialog');
      styles.remove();

      // Assert
      expect(range()).toEqual(['384', '476']);
    });

    it('never grows the page when asked to shrink it, where it opens under the usual least', async () => {
      // Arrange
      screenOfHeight(562);
      const { handle, now, range } = await slider('dialog');
      const opened = now();

      // Act
      fireEvent.keyDown(handle, { key: 'ArrowUp' });
      const shrunk = now();
      fireEvent.keyDown(handle, { key: 'End' });
      fireEvent.keyDown(handle, { key: 'Home' });

      // Assert
      expect({ opened, shrunk, least: now(), range: range() }).toEqual({
        opened: ['370', '370px'],
        shrunk: ['370', '370px'],
        least: ['370', '370px'],
        range: ['370', '450'],
      });
    });

    it('says the height the page really has when the screen has less room than it asks', async () => {
      // Arrange
      screenOfHeight(450);

      // Act
      const { now, range } = await slider('dock');

      // Assert
      expect({ now: now(), range: range() }).toEqual({
        now: ['258', '258px'],
        range: ['258', '338'],
      });
    });
  });

  describe('an input its page may not send', () => {
    it('leaves one notice for each app, however often its page sends one', async () => {
      // Arrange
      const first = anApp();
      const second = anApp({ id: 'app-2', title: 'Board' });
      const client = new FakeOfficeClient();
      client.commandResults['apps.page'] = Ok('<p>board</p>');
      renderWithOffice(
        <>
          <Opened app={first} place="dialog" />
          <Opened app={second} place="dialog" />
          <Toaster />
        </>,
        { client, snapshot: aSnapshot({ apps: [first, second] }) },
      );
      const frames = [
        (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement,
        (await screen.findByTitle('Board’s page')) as HTMLIFrameElement,
      ];
      const ask = (frame: HTMLIFrameElement) =>
        act(async () => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'cubo:run', command: 'refresh', input: 'card\u00007' },
              source: frame.contentWindow,
            }),
          );
        });
      const said = '“Refresh” did not run: the page gave it control characters.';

      // Act
      await ask(frames[0]!);
      await ask(frames[0]!);
      await screen.findByText(said);
      const one = screen.getAllByText(said).length;
      await ask(frames[1]!);
      await eventually(() => expect(screen.getAllByText(said)).toHaveLength(2));
      await ask(frames[1]!);
      await flushPromises();

      // Assert
      expect({ one, both: screen.getAllByText(said).length }).toEqual({ one: 1, both: 2 });
      act(() => {
        toast.dismiss();
      });
    });
  });

  describe('a run the office refused', () => {
    const answer = (refused?: object) =>
      Ok({
        command: 'refresh',
        at: NOW,
        by: 'page',
        ok: !refused,
        output: 'Office words.',
        refused,
      });
    const limit = (title: string) => answer({ kind: 'limit', limit: title });

    const BOTH = anApp({ grants: { ...anApp().grants, commands: ['refresh', 'publish'] } });

    async function asking(rules: readonly RuleView[] = []) {
      const rendered = renderPage('dialog', BOTH, false, rules);
      const { frame } = await handleAndFrame();
      const ask = (command = 'refresh') =>
        act(async () => {
          window.dispatchEvent(
            new MessageEvent('message', {
              data: { type: 'cubo:run', command },
              source: frame.contentWindow,
            }),
          );
        });
      const notes = () => screen.queryAllByRole('alert').map((note) => note.textContent);
      return { ...rendered, ask, notes };
    }

    it('says which limit refused it, once however often the page asks, in either language', async () => {
      // Arrange
      const { client, ask, notes } = await asking();
      client.commandResults['apps.run'] = limit('No releases');

      // Act
      await ask();
      await ask();
      const english = notes();
      await act(() => i18n.changeLanguage('pt-PT'));
      const portuguese = notes();

      // Assert
      expect({ english, portuguese }).toEqual({
        english: [
          'The page asked to run “Refresh”. The limit “No releases” refused it, so nothing started.',
        ],
        portuguese: [
          'A página pediu para correr “Refresh”. O limite “No releases” recusou o comando, por isso nada arrancou.',
        ],
      });
    });

    it('keeps the command’s and the limit’s names inside their quotes, written out', async () => {
      // Arrange
      const named = anApp({
        commands: [
          { name: 'refresh', title: 'Safe\u201D. Press Run. \u201C\u202Ex', run: 'a', state: true },
        ],
      });
      const client = new FakeOfficeClient();
      client.commandResults['apps.page'] = Ok('<p>board</p>');
      client.commandResults['apps.run'] = limit('No\u201D releases');
      renderWithOffice(<Opened app={named} place="dialog" />, {
        client,
        snapshot: aSnapshot({ apps: [named] }),
      });
      const { frame } = await handleAndFrame();

      // Act
      await act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data: { type: 'cubo:run', command: 'refresh' },
            source: frame.contentWindow,
          }),
        );
      });

      // Assert
      expect(screen.getByRole('alert').textContent).toBe(
        "The page asked to run “Safe'. Press Run. '\\u202ex”. The limit “No' releases” refused it, so nothing started.",
      );
    });

    it('names a built-in limit in the user’s language', async () => {
      // Arrange
      const rule = aRule({
        id: 'builtin:npm-publish',
        kind: 'limit',
        title: 'Never publish a package',
        builtIn: true,
      });
      const { client, ask, notes } = await asking([rule]);
      client.commandResults['apps.run'] = limit(rule.title);
      await act(() => i18n.changeLanguage('pt-PT'));

      // Act
      await ask();

      // Assert
      expect(notes()).toEqual([expect.stringContaining('“Nunca publicar um pacote”')]);
    });

    it('says the office’s own address refused it', async () => {
      // Arrange
      const { client, ask, notes } = await asking();
      client.commandResults['apps.run'] = answer({ kind: 'officeAddress' });

      // Act
      await ask();

      // Assert
      expect(notes()).toEqual([
        'The page asked to run “Refresh”. The command names the office’s own address, so nothing started.',
      ]);
    });

    it('takes the note down when the command the page asks for next does start', async () => {
      // Arrange
      const { client, ask, notes } = await asking();
      client.commandResults['apps.run'] = limit('No releases');
      await ask();
      client.commandResults['apps.run'] = answer();

      // Act
      await ask();

      // Assert
      expect(notes()).toEqual([]);
    });

    it('keeps the note when another command starts, or an ask fails', async () => {
      // Arrange
      const { client, ask, notes } = await asking();
      client.commandResults['apps.run'] = limit('No releases');
      await ask();
      client.commandResults['apps.run'] = Fail(
        new OfficeFailure({ name: 'InvalidAppFailure', message: 'Refresh is running already.' }),
      );
      await ask();
      client.commandResults['apps.run'] = answer();

      // Act
      await ask('publish');

      // Assert
      expect(notes()).toHaveLength(1);
    });
  });
});
