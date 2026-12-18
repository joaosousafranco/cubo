import type { AppView } from '@cubo/contract/contract/OfficeSnapshot';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anApp, aSnapshot } from '../../../../test/fixtures';
import { APP_HEIGHTS_KEY } from '../../../../test/kept-keys';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import type { AppPlace } from './AppHeights';
import { AppPage } from './AppPage';

const WINDOW_HEIGHT = window.innerHeight;

function renderPage(place: AppPlace = 'dialog', app: AppView = anApp(), scrolls = false) {
  const client = new FakeOfficeClient();
  client.commandResults['apps.page'] = Ok('<p>board</p>');
  const page = <AppPage app={app} floorId="floor-1" place={place} />;
  const rendered = renderWithOffice(
    scrolls ? <div style={{ overflowY: 'auto' }}>{page}</div> : page,
    {
      client,
      route: '/floors/floor-1',
      snapshot: aSnapshot({ apps: [app] }),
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
      }).toEqual({
        now: ['448', '448px'],
        min: '384',
        max: String(WINDOW_HEIGHT),
        orientation: 'horizontal',
        hint: 'Drag, or use the arrow keys, to resize the app; double-click for its usual height',
        grip: true,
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
});
