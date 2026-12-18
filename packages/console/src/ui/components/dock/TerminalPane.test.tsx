import type { TerminalTabView } from '@cubo/contract/contract/OfficeSnapshot';
import { act } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { FakeTerminalScreen } from '../../../../test/FakeTerminalScreen';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { TerminalPane } from './TerminalPane';

vi.mock('./TerminalScreen', async () => {
  const { FakeTerminalScreen: Screen } = await import('../../../../test/FakeTerminalScreen');
  return { openScreen: (element: HTMLElement) => new Screen(element) };
});

const TAB: TerminalTabView = {
  id: 'tab-1',
  floorId: 'floor-1',
  number: 1,
  title: 'bash',
  openedBy: { kind: 'you' },
  status: 'running',
  createdAt: '2026-12-11T10:00:00.000Z',
};

const settle = () => act(async () => undefined);

function renderPane(client = new FakeOfficeClient()) {
  return renderWithOffice(<TerminalPane tab={TAB} />, { client });
}

describe('TerminalPane', () => {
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
    FakeTerminalScreen.opened = [];
  });

  it('shows what the tab printed before, then newer output live, and takes the reader’s typing', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.histories['tab-1'] = { text: 'before$ ', seq: 2 };
    client.holdHistory();
    renderPane(client);
    act(() => {
      client.emit({ type: 'terminal', tabId: 'tab-1', seq: 2, data: 'already shown' });
      client.emit({ type: 'terminal', tabId: 'tab-1', seq: 3, data: 'early' });
      client.emit({ type: 'terminal', tabId: 'tab-2', seq: 9, data: 'another tab' });
    });

    // Act
    client.releaseHistory();
    await settle();
    act(() => {
      client.emit({ type: 'terminal', tabId: 'tab-1', seq: 3, data: 'repeated' });
      client.emit({ type: 'terminal', tabId: 'tab-1', seq: 4, data: 'live' });
    });
    FakeTerminalScreen.last.type('ls\r');

    // Assert
    expect({
      written: FakeTerminalScreen.last.written,
      focused: FakeTerminalScreen.last.focused,
      commands: client.commands,
    }).toEqual({
      written: ['before$ ', 'early', 'live'],
      focused: true,
      commands: [
        { name: 'terminals.resize', input: { tabId: 'tab-1', cols: 80, rows: 24 } },
        { name: 'terminals.write', input: { tabId: 'tab-1', data: 'ls\r' } },
      ],
    });
  });

  it('starts from nothing when the history cannot be read', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    renderPane(client);
    await settle();

    // Act
    act(() => client.emit({ type: 'terminal', tabId: 'tab-1', seq: 1, data: 'first' }));

    // Assert
    expect(FakeTerminalScreen.last.written).toEqual(['', 'first']);
  });

  it('gives the shell the pane’s size whenever it changes', async () => {
    // Arrange
    const { client } = renderPane();
    const screen = FakeTerminalScreen.last;

    // Act
    resizeCallbacks[0]?.();
    screen.size = undefined;
    resizeCallbacks[0]?.();
    screen.size = { cols: 100, rows: 30 };
    resizeCallbacks[0]?.();
    await settle();

    // Assert
    expect(client.commands.map((command) => command.input)).toEqual([
      { tabId: 'tab-1', cols: 80, rows: 24 },
      { tabId: 'tab-1', cols: 100, rows: 30 },
    ]);
  });

  it('lets go of the screen when it closes, and ignores a history that arrives late', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.histories['tab-1'] = { text: 'late', seq: 1 };
    client.holdHistory();
    const { unmount } = renderPane(client);
    const screen = FakeTerminalScreen.last;

    // Act
    unmount();
    client.releaseHistory();
    await settle();

    // Assert
    expect([screen.disposed, screen.written]).toEqual([true, []]);
  });

  it('draws again after the office reconnects, and nothing while it is away', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.histories['tab-1'] = { text: 'again', seq: 1 };
    renderPane(client);
    await settle();
    const first = FakeTerminalScreen.last;

    // Act
    act(() => client.status('offline'));
    const away = FakeTerminalScreen.opened.length;
    act(() => client.status('online'));
    await settle();

    // Assert
    expect([
      first.disposed,
      away,
      FakeTerminalScreen.opened.length,
      FakeTerminalScreen.last.written,
    ]).toEqual([true, 1, 2, ['again']]);
  });
});
