import type { BrowserTab } from '../../domain/ports/BrowserTab';

/** Fields whose focus means a click or a choice, not text being written. */
const NOT_WRITING = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/** The meta tag in which the office names the console build of the page it serves. */
const BUILD_META = 'meta[name="cubo-build"]';

/** The browser tab the console runs in. */
export class WindowTab implements BrowserTab {
  constructor(
    private readonly document: Pick<Document, 'activeElement' | 'querySelector'>,
    private readonly location: Pick<Location, 'reload'>,
  ) {}

  loadedBuild(): string | undefined {
    return this.document.querySelector<HTMLMetaElement>(BUILD_META)?.content || undefined;
  }

  dialogOpen(): boolean {
    return this.document.querySelector('[role="dialog"]') !== null;
  }

  typing(): boolean {
    const focused = this.document.activeElement;
    if (focused instanceof HTMLTextAreaElement) return true;
    if (focused instanceof HTMLInputElement) return !NOT_WRITING.has(focused.type);
    return focused instanceof HTMLElement && focused.isContentEditable === true;
  }

  reload(): void {
    this.location.reload();
  }
}
