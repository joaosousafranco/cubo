import { Ok } from '@jsfsi-core/ts-crossplatform';
import { act, fireEvent, screen } from '@testing-library/react';

import type { AppView } from '#shared/contract/OfficeSnapshot';

import { FakeOfficeClient } from '../../test/FakeOfficeClient';
import { anApp, aSnapshot } from '../../test/fixtures';
import { renderWithOffice } from '../../test/renderWithOffice';
import type { AppPlace } from './AppHeights';
import { APP_HEIGHTS_KEY } from './AppHeights';
import { AppPage } from './AppPage';

const WINDOW_HEIGHT = window.innerHeight;

function renderPage(place: AppPlace = 'dialog', app: AppView = anApp()) {
  const client = new FakeOfficeClient();
  client.commandResults['apps.page'] = Ok('<p>board</p>');
  const rendered = renderWithOffice(<AppPage app={app} floorId="floor-1" place={place} />, {
    client,
    route: '/floors/floor-1',
    snapshot: aSnapshot({ apps: [app] }),
  });
  return { ...rendered, client };
}

async function handleAndFrame() {
  const frame = (await screen.findByTitle('Release notes’s page')) as HTMLIFrameElement;
  const handle = screen.getByRole('separator', { name: 'Resize the app' });
  return { frame, handle, now: () => [handle.getAttribute('aria-valuenow'), frame.style.height] };
}

const kept = () => JSON.parse(localStorage.getItem(APP_HEIGHTS_KEY) ?? 'null');

describe('AppPage', () => {
  afterEach(() => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: WINDOW_HEIGHT });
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
      fireEvent.pointerUp(handle);
      const afterDrag = covered();
      fireEvent.pointerMove(handle, { clientY: 600 });

      // Assert
      expect({ whileDragging, dragged, tallest, least, afterDrag, end: now(), kept: kept() }).toEqual({
        whileDragging: true,
        dragged: ['584', '584px'],
        tallest: [String(WINDOW_HEIGHT), `${WINDOW_HEIGHT}px`],
        least: ['384', '384px'],
        afterDrag: false,
        end: ['484', '484px'],
        kept: { 'dialog:app-1': 484 },
      });
    });

    it('stops dragging when the pointer is cancelled', async () => {
      // Arrange
      renderPage();
      const { handle, now } = await handleAndFrame();

      // Act
      fireEvent.pointerDown(handle, { clientY: 100, pointerId: 1 });
      fireEvent.pointerCancel(handle);
      fireEvent.pointerMove(handle, { clientY: 300 });

      // Assert
      expect({ now: now(), covered: document.querySelector('div[aria-hidden].absolute') }).toEqual({
        now: ['384', '384px'],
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
      const steps = [press('ArrowDown'), press('ArrowDown'), press('ArrowUp'), press('End'), press('Enter')];
      const back = [press('Home'), press('ArrowUp')];

      // Assert
      expect({ steps, back }).toEqual({
        steps: ['416', '448', '416', String(WINDOW_HEIGHT), String(WINDOW_HEIGHT)],
        back: ['384', '384'],
      });
    });

    it('opens an app at the height kept for it in that place, and another place or app at its own', async () => {
      // Arrange
      localStorage.setItem(APP_HEIGHTS_KEY, JSON.stringify({ 'dialog:app-1': 600, 'dock:app-2': 500 }));

      // Act
      const dialog = renderPage('dialog');
      const inDialog = (await handleAndFrame()).now();
      dialog.unmount();
      const dock = renderPage('dock');
      const inDock = (await handleAndFrame()).now();
      dock.unmount();

      // Assert
      expect({ inDialog, inDock }).toEqual({ inDialog: ['600', '600px'], inDock: ['448', '448px'] });
    });

    it('goes back to the usual height on a double-click, forgetting the one kept', async () => {
      // Arrange
      localStorage.setItem(APP_HEIGHTS_KEY, JSON.stringify({ 'dialog:app-1': 600, 'dock:app-1': 700 }));
      renderPage('dialog');
      const { handle, now } = await handleAndFrame();

      // Act
      fireEvent.doubleClick(handle);

      // Assert
      expect({ now: now(), kept: kept() }).toEqual({ now: ['384', '384px'], kept: { 'dock:app-1': 700 } });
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
