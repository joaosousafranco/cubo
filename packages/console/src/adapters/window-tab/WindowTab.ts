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

/** The browser tab the console runs in. */
export class WindowTab implements BrowserTab {
  constructor(
    private readonly document: Pick<Document, 'activeElement'>,
    private readonly location: Pick<Location, 'reload'>,
  ) {}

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
