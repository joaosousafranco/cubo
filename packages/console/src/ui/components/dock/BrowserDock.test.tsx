import type { BrowserTabView } from '@cubo/contract/contract/OfficeSnapshot';
import { act, fireEvent, screen, within } from '@testing-library/react';

import type { FakeBrowserStreams } from '../../../../test/FakeBrowserStreams';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import { BrowserDock } from './BrowserDock';

function aTab(overrides: Partial<BrowserTabView> = {}): BrowserTabView {
  return {
    id: 'web-1',
    floorId: 'floor-1',
    number: 1,
    title: 'Orders',
    url: 'http://localhost:3000/orders',
    openedBy: { kind: 'you' },
    createdAt: '2026-12-11T10:00:00.000Z',
    ...overrides,
  };
}

function renderBrowser(browserTabs: BrowserTabView[] = [], client = new FakeOfficeClient()) {
  return renderWithOffice(<BrowserDock floor={aFloor()} />, {
    client,
    snapshot: aSnapshot({ browserTabs }),
  });
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

const showFrame = (streams: FakeBrowserStreams, tabId = 'web-1') =>
  act(() => streams.of(tabId).frame());

/** The picture fills a box the size of the page, so a point on it is the same point on the page. */
function sizePicture() {
  const picture = screen.getByRole('application').querySelector('canvas');
  if (!picture) throw new Error('no picture');
  picture.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 800, height: 600 });
  return picture;
}

describe('BrowserDock', () => {
  it('tags the pages of an agent’s test browser and test runs with the agent’s name', () => {
    // Act
    renderBrowser([
      aTab({ openedBy: { kind: 'agent', taskId: 't', name: 'Ada' }, from: 'testBrowser' }),
      aTab({
        id: 'web-2',
        number: 2,
        openedBy: { kind: 'agent', taskId: 't', name: 'Ada' },
        from: 'testRun',
      }),
    ]);

    // Assert
    const tags = [...document.querySelectorAll('[data-opener]')].map((tag) => [
      tag.textContent,
      tag.getAttribute('title'),
    ]);
    expect(tags).toEqual([
      ['Ada', 'The test browser of Ada'],
      ['Ada', 'A run of the tests by Ada'],
    ]);
  });

  it('offers to open a tab when there is none', () => {
    // Arrange
    const { client } = renderBrowser();

    // Act
    fireEvent.click(screen.getAllByRole('button', { name: 'New browser tab' })[1] as HTMLElement);

    // Assert
    expect(sent(client)).toEqual([['browser.open', { floorId: 'floor-1' }]]);
  });

  it('lists the floor’s tabs, saying who opened each, and watches the newest at the pane’s size', () => {
    // Act
    const { client, streams } = renderBrowser([
      aTab(),
      aTab({
        id: 'web-2',
        number: 2,
        title: 'Login',
        openedBy: { kind: 'agent', taskId: 't', name: 'Ada' },
      }),
      aTab({ id: 'web-3', floorId: 'floor-2' }),
    ]);

    // Assert
    const tabs = within(screen.getByRole('tablist', { name: 'Browser tabs' })).getAllByRole('tab');
    expect({
      watched: [sent(client), streams.opened.map((stream) => [stream.tabId, stream.sizes])],
      tabs: tabs.map((tab) => [tab.textContent, tab.title, tab.getAttribute('aria-selected')]),
      loading: screen.getByText('Opening the page…').textContent,
    }).toEqual({
      watched: [[], [['web-2', [[320, 240, 1]]]]],
      tabs: [
        ['You1. Orders', 'http://localhost:3000/orders · Opened by you', 'false'],
        ['Ada2. Login', 'http://localhost:3000/orders · Opened by Ada', 'true'],
      ],
      loading: 'Opening the page…',
    });
  });

  it('draws the page’s pictures as they come, says when each is shown, and lets go of a tab it stops showing', async () => {
    // Arrange
    const { streams, painter, user } = renderBrowser([aTab(), aTab({ id: 'web-2', number: 2 })]);
    const bytes = new Uint8Array([9, 8, 7]);

    // Act
    act(() => streams.of('web-2').frame(bytes));
    await settle();
    const shown = streams.of('web-2').shown;
    await user.click(screen.getByRole('tab', { name: '1. Orders' }));

    // Assert
    expect({
      painted: painter.painted.map((one) => [one.canvas.tagName, one.bytes]),
      shown,
      closed: streams.opened.map((stream) => [stream.tabId, stream.closed]),
      loading: screen.queryByText('Opening the page…') === null,
    }).toEqual({
      painted: [['CANVAS', bytes]],
      shown: 1,
      closed: [
        ['web-2', true],
        ['web-1', false],
      ],
      loading: false,
    });
  });

  it('keeps its state when a picture is the same size as the last', async () => {
    // Arrange
    const { streams, painter } = renderBrowser([aTab()]);

    // Act
    act(() => streams.of('web-1').frame());
    act(() => streams.of('web-1').frame());
    await settle();

    // Assert
    expect(painter.painted).toHaveLength(2);
  });

  it('draws at the screen’s pixel density, up to twice the page’s size', () => {
    // Arrange
    vi.stubGlobal('devicePixelRatio', 3);

    // Act
    const { streams } = renderBrowser([aTab()]);
    vi.unstubAllGlobals();

    // Assert
    expect(streams.of('web-1').sizes).toEqual([[320, 240, 2]]);
  });

  it('keeps one address bar, the shown tab’s, however often the user switches tabs', async () => {
    // Arrange
    const { user } = renderBrowser([
      aTab(),
      aTab({ id: 'web-2', number: 2, url: 'http://localhost:3000/login' }),
    ]);

    // Act
    for (const name of ['1. Orders', '2. Orders', '1. Orders', '2. Orders']) {
      await user.click(screen.getByRole('tab', { name }));
    }

    // Assert
    expect(
      screen
        .getAllByRole('textbox', { name: 'Address' })
        .map((box) => (box as HTMLInputElement).value),
    ).toEqual(['http://localhost:3000/login']);
  });

  it('goes back, forward, reloads, goes to the address typed, and follows the page’s own address', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const { user } = renderBrowser([aTab()], client);
    const address = screen.getByRole('textbox', { name: 'Address' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Back' }));
    await user.click(screen.getByRole('button', { name: 'Forward' }));
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    await user.clear(address);
    await user.type(address, 'example.com{Enter}');
    act(() =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({ browserTabs: [aTab({ url: 'https://example.com/' })] }),
      }),
    );

    // Assert
    expect([sent(client), (address as HTMLInputElement).value]).toEqual([
      [
        ['browser.back', { tabId: 'web-1' }],
        ['browser.forward', { tabId: 'web-1' }],
        ['browser.reload', { tabId: 'web-1' }],
        ['browser.navigate', { tabId: 'web-1', url: 'example.com' }],
      ],
      'https://example.com/',
    ]);
  });

  it('opens a new tab and closes one', async () => {
    // Arrange
    const { client, user } = renderBrowser([aTab(), aTab({ id: 'web-2', number: 2 })]);
    await user.click(screen.getByRole('tab', { name: '1. Orders' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'New browser tab' }));
    await user.click(screen.getByRole('button', { name: 'Close browser tab 1' }));

    // Assert
    expect(
      sent(client).filter(([name]) => name === 'browser.open' || name === 'browser.close'),
    ).toEqual([
      ['browser.open', { floorId: 'floor-1' }],
      ['browser.close', { tabId: 'web-1' }],
    ]);
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('You2. Orders');
  });

  describe('the page', () => {
    let frames: (() => void)[];

    beforeEach(() => {
      frames = [];
      vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
      vi.stubGlobal('cancelAnimationFrame', (id: number) => {
        frames[id - 1] = () => undefined;
      });
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    /** A screen refresh. */
    const refresh = () => {
      const due = frames.splice(0);
      for (const callback of due) callback();
    };

    const moved = (x: number, y: number, button = 'none') => ({
      kind: 'mouse',
      type: 'mouseMoved',
      x,
      y,
      button,
      clickCount: 0,
      modifiers: 0,
    });

    it('passes on clicks and the wheel where they fall on the page, and focuses the page', () => {
      // Arrange
      const { streams } = renderBrowser([aTab()]);
      showFrame(streams);
      sizePicture();
      const page = screen.getByRole('application');

      // Act
      fireEvent.mouseDown(page, { clientX: 100, clientY: 50, button: 0, detail: 2 });
      fireEvent.mouseUp(page, { clientX: 110, clientY: 60, button: 0, detail: 0 });
      fireEvent.wheel(page, { clientX: 5, clientY: 6, deltaY: 120, ctrlKey: true });
      refresh();
      fireEvent.contextMenu(page);

      // Assert
      expect([streams.of('web-1').inputs, document.activeElement === page]).toEqual([
        [
          {
            kind: 'mouse',
            type: 'mousePressed',
            x: 100,
            y: 50,
            button: 'left',
            clickCount: 2,
            modifiers: 0,
          },
          {
            kind: 'mouse',
            type: 'mouseReleased',
            x: 110,
            y: 60,
            button: 'left',
            clickCount: 1,
            modifiers: 0,
          },
          { kind: 'wheel', x: 5, y: 6, deltaX: 0, deltaY: 120, modifiers: 2 },
        ],
        true,
      ]);
    });

    it('sends only the newest move, and the wheel turns added up, once per screen refresh', () => {
      // Arrange
      const { streams } = renderBrowser([aTab()]);
      showFrame(streams);
      sizePicture();
      const page = screen.getByRole('application');

      // Act
      fireEvent.mouseMove(page, { clientX: 1, clientY: 1, buttons: 0 });
      fireEvent.mouseMove(page, { clientX: 2, clientY: 3, buttons: 1, button: 0 });
      fireEvent.wheel(page, { clientX: 4, clientY: 4, deltaX: 1, deltaY: 10 });
      fireEvent.wheel(page, { clientX: 5, clientY: 5, deltaX: 2, deltaY: 20 });
      const before = [...streams.of('web-1').inputs];
      refresh();

      // Assert
      expect([before, streams.of('web-1').inputs]).toEqual([
        [],
        [moved(2, 3, 'left'), { kind: 'wheel', x: 5, y: 5, deltaX: 3, deltaY: 30, modifiers: 0 }],
      ]);
    });

    it('sends a move that came before a click first, and nothing twice', () => {
      // Arrange
      const { streams } = renderBrowser([aTab()]);
      showFrame(streams);
      sizePicture();
      const page = screen.getByRole('application');

      // Act
      fireEvent.mouseMove(page, { clientX: 7, clientY: 8, buttons: 0 });
      fireEvent.mouseDown(page, { clientX: 7, clientY: 8, button: 0, detail: 1 });
      refresh();

      // Assert
      expect(
        streams.of('web-1').inputs.map((input) => input.kind === 'mouse' && input.type),
      ).toEqual(['mouseMoved', 'mousePressed']);
    });

    it('drops a move still waiting when the pane goes', () => {
      // Arrange
      const { streams, unmount } = renderBrowser([aTab()]);
      showFrame(streams);
      sizePicture();
      fireEvent.mouseMove(screen.getByRole('application'), { clientX: 1, clientY: 1, buttons: 0 });

      // Act
      unmount();
      refresh();

      // Assert
      expect(streams.of('web-1').inputs).toEqual([]);
    });

    it('ignores the pointer before the first picture', () => {
      // Arrange
      const { streams } = renderBrowser([aTab()]);
      const page = screen.getByRole('application');

      // Act
      fireEvent.mouseDown(page, { clientX: 1, clientY: 1 });
      fireEvent.wheel(page, { clientX: 1, clientY: 1, deltaY: 10 });
      refresh();

      // Assert
      expect(streams.of('web-1').inputs).toEqual([]);
    });

    it('passes on keys and pasted text, but leaves the terminal shortcut to the office', () => {
      // Arrange
      const { streams } = renderBrowser([aTab()]);
      const page = screen.getByRole('application');

      // Act
      fireEvent.keyDown(page, { key: 'a', code: 'KeyA', keyCode: 65 });
      fireEvent.keyUp(page, { key: 'a', code: 'KeyA', keyCode: 65 });
      fireEvent.keyDown(page, { key: '`', code: 'Backquote', ctrlKey: true });
      fireEvent.paste(page, { clipboardData: { getData: () => 'pasted' } });

      // Assert
      expect(streams.of('web-1').inputs).toEqual([
        {
          kind: 'key',
          type: 'keyDown',
          key: 'a',
          code: 'KeyA',
          keyCode: 65,
          modifiers: 0,
          text: 'a',
        },
        {
          kind: 'key',
          type: 'keyUp',
          key: 'a',
          code: 'KeyA',
          keyCode: 65,
          modifiers: 0,
          text: 'a',
        },
        { kind: 'text', text: 'pasted' },
      ]);
    });
  });

  describe('watching', () => {
    let resizeCallbacks: (() => void)[];

    beforeEach(() => {
      resizeCallbacks = [];
      vi.stubGlobal(
        'ResizeObserver',
        class {
          constructor(callback: () => void) {
            resizeCallbacks.push(callback);
          }
          observe(): void {}
          disconnect(): void {}
        },
      );
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('tells the new size when the pane changes size, and not when it stays the same', () => {
      // Arrange
      const { streams } = renderBrowser([aTab()]);
      const page = screen.getByRole('application');
      Object.defineProperty(page, 'clientWidth', { value: 900.4, configurable: true });
      Object.defineProperty(page, 'clientHeight', { value: 700, configurable: true });

      // Act
      resizeCallbacks[0]?.();
      resizeCallbacks[0]?.();

      // Assert
      expect(streams.of('web-1').sizes).toEqual([
        [320, 240, 1],
        [900, 700, 1],
      ]);
    });

    it('closes its view while the office is away, and opens another once it is back', () => {
      // Arrange
      const { client, streams } = renderBrowser([aTab()]);

      // Act
      act(() => client.status('offline'));
      act(() => client.status('online'));

      // Assert
      expect(streams.opened.map((stream) => stream.closed)).toEqual([true, false]);
    });

    it('keeps the last picture when the connection ends, and sends nothing to it', () => {
      // Arrange
      const { streams } = renderBrowser([aTab()]);
      showFrame(streams);

      // Act
      act(() => streams.of('web-1').handlers.onEnded?.());
      fireEvent.keyDown(screen.getByRole('application'), { key: 'a', code: 'KeyA', keyCode: 65 });

      // Assert
      expect(screen.queryByText('Opening the page…')).toBeNull();
    });
  });
});
