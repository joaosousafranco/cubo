import '@xterm/xterm/css/xterm.css';

import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';

/** A terminal drawn in the page: what it shows, what the reader types, and its size in characters. */
export type TerminalScreen = {
  write(data: string): void;
  onInput(listener: (data: string) => void): void;
  /** Fits the screen to its element; its new size, or undefined while the element has no room. */
  fit(): { readonly cols: number; readonly rows: number } | undefined;
  focus(): void;
  dispose(): void;
};

/** One palette for both themes: a terminal reads best dark. */
const THEME = {
  background: '#09090b',
  foreground: '#e4e4e7',
  cursor: '#e4e4e7',
  selectionBackground: '#3f3f46',
};

/** Draws a terminal in the element, with xterm.js. */
export function openScreen(element: HTMLElement): TerminalScreen {
  const terminal = new Terminal({
    cursorBlink: true,
    fontSize: 13,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
    scrollback: 5000,
    theme: THEME,
  });
  const fitter = new FitAddon();
  terminal.loadAddon(fitter);
  terminal.open(element);
  return {
    write: (data) => terminal.write(data),
    onInput: (listener) => {
      terminal.onData(listener);
    },
    fit: () => {
      const proposed = fitter.proposeDimensions();
      if (!proposed || !(proposed.cols > 0) || !(proposed.rows > 0)) return undefined;
      fitter.fit();
      return { cols: terminal.cols, rows: terminal.rows };
    },
    focus: () => terminal.focus(),
    dispose: () => terminal.dispose(),
  };
}
