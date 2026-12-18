import type { TerminalScreen } from '../src/ui/components/dock/TerminalScreen';

/** A terminal screen that only remembers what it was shown; the test types for the reader and sets its size. */
export class FakeTerminalScreen implements TerminalScreen {
  static opened: FakeTerminalScreen[] = [];
  readonly written: string[] = [];
  size: { cols: number; rows: number } | undefined = { cols: 80, rows: 24 };
  focused = false;
  disposed = false;
  private listener: ((data: string) => void) | undefined;

  constructor(readonly element: HTMLElement) {
    FakeTerminalScreen.opened.push(this);
  }

  static get last(): FakeTerminalScreen {
    const screen = FakeTerminalScreen.opened.at(-1);
    if (!screen) throw new Error('No terminal screen opened');
    return screen;
  }

  write(data: string): void {
    this.written.push(data);
  }

  onInput(listener: (data: string) => void): void {
    this.listener = listener;
  }

  fit(): { cols: number; rows: number } | undefined {
    return this.size;
  }

  focus(): void {
    this.focused = true;
  }

  dispose(): void {
    this.disposed = true;
  }

  type(data: string): void {
    this.listener?.(data);
  }
}
