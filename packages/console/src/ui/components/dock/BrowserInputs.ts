import type { CommandInput } from '@cubo/contract/contract/Commands';

export type BrowserInput = CommandInput<'browser.input'>['input'];

type Modifiers = {
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
};

/** The keys held down, as the DevTools protocol counts them: Alt 1, Ctrl 2, Meta 4, Shift 8. */
export function modifiersOf(event: Modifiers): number {
  return (
    (event.altKey ? 1 : 0) |
    (event.ctrlKey ? 2 : 0) |
    (event.metaKey ? 4 : 0) |
    (event.shiftKey ? 8 : 0)
  );
}

const BUTTONS = ['left', 'middle', 'right'] as const;

export function buttonOf(button: number): 'none' | 'left' | 'middle' | 'right' {
  return BUTTONS[button] ?? 'none';
}

/** Where on the page a point of its picture is, the picture being drawn at `rect` and the page `width` by `height`. */
export function pointOn(
  rect: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
  page: { readonly width: number; readonly height: number },
  clientX: number,
  clientY: number,
): { readonly x: number; readonly y: number } {
  const scale =
    rect.width > 0 && rect.height > 0
      ? Math.min(rect.width / page.width, rect.height / page.height)
      : 1;
  const left = rect.left + (rect.width - page.width * scale) / 2;
  const top = rect.top + (rect.height - page.height * scale) / 2;
  return { x: Math.round((clientX - left) / scale), y: Math.round((clientY - top) / scale) };
}

type Key = Modifiers & { readonly key: string; readonly code: string; readonly keyCode: number };

/** A key the reader pressed or let go, as the page should feel it; a printable key brings its text. */
export function keyInput(event: Key, type: 'keyDown' | 'keyUp'): BrowserInput {
  const modifiers = modifiersOf(event);
  const printable = event.key.length === 1 && !event.ctrlKey && !event.metaKey;
  return {
    kind: 'key',
    type,
    key: event.key,
    code: event.code,
    keyCode: event.keyCode,
    modifiers,
    ...(printable ? { text: event.key } : {}),
  };
}
