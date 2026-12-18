import type { BrowserTabView } from '@cubo/contract/contract/OfficeSnapshot';
import { act, fireEvent, screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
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

const FRAME = { data: 'anBn', width: 800, height: 600 };

function renderBrowser(browserTabs: BrowserTabView[] = [], client = new FakeOfficeClient()) {
  return renderWithOffice(<BrowserDock floor={aFloor()} />, {
    client,
    snapshot: aSnapshot({ browserTabs }),
  });
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

const showFrame = (client: FakeOfficeClient, tabId = 'web-1') =>
  act(() => client.emit({ type: 'browser', tabId, frame: FRAME }));

/** The picture fills a box the size of the page, so a point on it is the same point on the page. */
function sizePicture() {
  const picture = screen.getByRole('application').querySelector('img');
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
    const { client } = renderBrowser([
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
      tabs: tabs.map((tab) => [tab.textContent, tab.title, tab.getAttribute('aria-selected')]),
      sent: sent(client),
      loading: screen.getByText('Opening the page…').textContent,
    }).toEqual({
      tabs: [
        ['You1. Orders', 'http://localhost:3000/orders · Opened by you', 'false'],
        ['Ada2. Login', 'http://localhost:3000/orders · Opened by Ada', 'true'],
      ],
      sent: [['browser.watch', { tabId: 'web-2', width: 320, height: 240 }]],
      loading: 'Opening the page…',
    });
  });

  it('shows the page’s pictures as they come, and stops watching when it shows another tab', async () => {
    // Arrange
    const { client, user } = renderBrowser([aTab(), aTab({ id: 'web-2', number: 2 })]);
    showFrame(client, 'web-2');
    const shown = screen.getByRole('application').querySelector('img')?.getAttribute('src');

    // Act
    await user.click(screen.getByRole('tab', { name: '1. Orders' }));

    // Assert
    expect([shown, sent(client)]).toEqual([
      'data:image/jpeg;base64,anBn',
      [
        ['browser.watch', { tabId: 'web-2', width: 320, height: 240 }],
        ['browser.unwatch', { tabId: 'web-2' }],
        ['browser.watch', { tabId: 'web-1', width: 320, height: 240 }],
      ],
    ]);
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
    expect([sent(client).slice(1), (address as HTMLInputElement).value]).toEqual([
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
    function inputs(client: FakeOfficeClient) {
      return client.commands
        .filter((command) => command.name === 'browser.input')
        .map((command) => command.input);
    }

    it('passes on clicks, moves while a button is held and the wheel, where they fall on the page', () => {
      // Arrange
      const { client } = renderBrowser([aTab()]);
      showFrame(client);
      const picture = sizePicture();
      const page = screen.getByRole('application');

      // Act
      fireEvent.mouseDown(page, { clientX: 100, clientY: 50, button: 0, detail: 2 });
      fireEvent.mouseMove(page, {
        clientX: 110,
        clientY: 60,
        buttons: 1,
        button: 0,
        timeStamp: 1000,
      });
      fireEvent.mouseUp(page, { clientX: 110, clientY: 60, button: 0, detail: 0 });
      fireEvent.wheel(page, { clientX: 5, clientY: 6, deltaY: 120, ctrlKey: true });
      fireEvent.contextMenu(page);

      // Assert
      expect([inputs(client), document.activeElement === page, picture.draggable]).toEqual([
        [
          {
            tabId: 'web-1',
            input: {
              kind: 'mouse',
              type: 'mousePressed',
              x: 100,
              y: 50,
              button: 'left',
              clickCount: 2,
              modifiers: 0,
            },
          },
          {
            tabId: 'web-1',
            input: {
              kind: 'mouse',
              type: 'mouseMoved',
              x: 110,
              y: 60,
              button: 'left',
              clickCount: 0,
              modifiers: 0,
            },
          },
          {
            tabId: 'web-1',
            input: {
              kind: 'mouse',
              type: 'mouseReleased',
              x: 110,
              y: 60,
              button: 'left',
              clickCount: 1,
              modifiers: 0,
            },
          },
          {
            tabId: 'web-1',
            input: { kind: 'wheel', x: 5, y: 6, deltaX: 0, deltaY: 120, modifiers: 2 },
          },
        ],
        true,
        false,
      ]);
    });

    it('sends hovering moves without a button, but not more often than it should', () => {
      // Arrange
      vi.useFakeTimers({ toFake: ['Date'] });
      const { client } = renderBrowser([aTab()]);
      showFrame(client);
      sizePicture();
      const page = screen.getByRole('application');
      const hover = (at: number, time: number) => {
        vi.setSystemTime(time);
        fireEvent.mouseMove(page, { clientX: at, clientY: at, buttons: 0 });
      };

      // Act
      hover(1, 1000);
      hover(2, 1010);
      hover(3, 1100);
      vi.useRealTimers();

      // Assert
      const moved = (at: number) => ({
        tabId: 'web-1',
        input: {
          kind: 'mouse',
          type: 'mouseMoved',
          x: at,
          y: at,
          button: 'none',
          clickCount: 0,
          modifiers: 0,
        },
      });
      expect(inputs(client)).toEqual([moved(1), moved(3)]);
    });

    it('ignores the pointer before the first picture', () => {
      // Arrange
      const { client } = renderBrowser([aTab()]);
      const page = screen.getByRole('application');

      // Act
      fireEvent.mouseDown(page, { clientX: 1, clientY: 1 });
      fireEvent.wheel(page, { clientX: 1, clientY: 1, deltaY: 10 });

      // Assert
      expect(inputs(client)).toEqual([]);
    });

    it('passes on keys and pasted text, but leaves the terminal shortcut to the office', () => {
      // Arrange
      const { client } = renderBrowser([aTab()]);
      const page = screen.getByRole('application');

      // Act
      fireEvent.keyDown(page, { key: 'a', code: 'KeyA', keyCode: 65 });
      fireEvent.keyUp(page, { key: 'a', code: 'KeyA', keyCode: 65 });
      fireEvent.keyDown(page, { key: '`', code: 'Backquote', ctrlKey: true });
      fireEvent.paste(page, { clipboardData: { getData: () => 'pasted' } });

      // Assert
      expect(inputs(client)).toEqual(
        [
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
        ].map((input) => ({ tabId: 'web-1', input })),
      );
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

    it('watches again at the new size when the pane changes size, and not when it stays the same', () => {
      // Arrange
      const { client } = renderBrowser([aTab()]);
      const page = screen.getByRole('application');
      Object.defineProperty(page, 'clientWidth', { value: 900.4, configurable: true });
      Object.defineProperty(page, 'clientHeight', { value: 700, configurable: true });

      // Act
      resizeCallbacks[0]?.();
      resizeCallbacks[0]?.();

      // Assert
      expect(sent(client)).toEqual([
        ['browser.watch', { tabId: 'web-1', width: 320, height: 240 }],
        ['browser.unwatch', { tabId: 'web-1' }],
        ['browser.watch', { tabId: 'web-1', width: 900, height: 700 }],
      ]);
    });

    it('stops watching while the office is away, and watches again once it is back', () => {
      // Arrange
      const { client } = renderBrowser([aTab()]);

      // Act
      act(() => client.status('offline'));
      act(() => client.status('online'));

      // Assert
      expect(sent(client).map(([name]) => name)).toEqual([
        'browser.watch',
        'browser.unwatch',
        'browser.watch',
      ]);
    });
  });
});
