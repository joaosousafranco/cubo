const xterm = vi.hoisted(() => {
  class FakeTerminal {
    static last: FakeTerminal | undefined;
    readonly written: string[] = [];
    readonly addons: unknown[] = [];
    cols = 80;
    rows = 24;
    opened: HTMLElement | undefined;
    focused = false;
    disposed = false;
    listener: ((data: string) => void) | undefined;

    constructor(readonly options: Record<string, unknown>) {
      FakeTerminal.last = this;
    }

    loadAddon(addon: unknown): void {
      this.addons.push(addon);
    }

    open(element: HTMLElement): void {
      this.opened = element;
    }

    write(data: string): void {
      this.written.push(data);
    }

    onData(listener: (data: string) => void): void {
      this.listener = listener;
    }

    focus(): void {
      this.focused = true;
    }

    dispose(): void {
      this.disposed = true;
    }
  }

  class FakeFitAddon {
    static proposed: { cols: number; rows: number } | undefined = { cols: 120, rows: 40 };
    fits = 0;

    proposeDimensions() {
      return FakeFitAddon.proposed;
    }

    fit(): void {
      this.fits += 1;
      const terminal = FakeTerminal.last;
      if (terminal && FakeFitAddon.proposed) {
        terminal.cols = FakeFitAddon.proposed.cols;
        terminal.rows = FakeFitAddon.proposed.rows;
      }
    }
  }

  return { FakeTerminal, FakeFitAddon };
});

vi.mock('@xterm/xterm', () => ({ Terminal: xterm.FakeTerminal }));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: xterm.FakeFitAddon }));

import { openScreen } from './TerminalScreen';

function terminal() {
  const last = xterm.FakeTerminal.last;
  if (!last) throw new Error('No terminal');
  return last;
}

describe('openScreen', () => {
  afterEach(() => {
    xterm.FakeFitAddon.proposed = { cols: 120, rows: 40 };
  });

  it('draws a terminal in the element and passes on what is written and typed', () => {
    // Arrange
    const element = document.createElement('div');
    const screen = openScreen(element);
    const typed: string[] = [];
    screen.onInput((data) => typed.push(data));

    // Act
    screen.write('hello');
    terminal().listener?.('ls\r');
    screen.focus();
    screen.dispose();

    // Assert
    expect({
      opened: terminal().opened,
      addons: terminal().addons.length,
      written: terminal().written,
      typed,
      focused: terminal().focused,
      disposed: terminal().disposed,
      scrollback: terminal().options.scrollback,
    }).toEqual({
      opened: element,
      addons: 1,
      written: ['hello'],
      typed: ['ls\r'],
      focused: true,
      disposed: true,
      scrollback: 5000,
    });
  });

  it('fits the terminal to its element and says its size', () => {
    // Arrange
    const screen = openScreen(document.createElement('div'));

    // Act
    const size = screen.fit();

    // Assert
    expect(size).toEqual({ cols: 120, rows: 40 });
  });

  it.each([
    ['no room at all', undefined],
    ['no columns', { cols: 0, rows: 40 }],
    ['no rows', { cols: 120, rows: Number.NaN }],
  ])('leaves the size alone with %s', (_name, proposed) => {
    // Arrange
    xterm.FakeFitAddon.proposed = proposed;
    const screen = openScreen(document.createElement('div'));

    // Act
    const size = screen.fit();

    // Assert
    expect([size, terminal().cols]).toEqual([undefined, 80]);
  });
});
