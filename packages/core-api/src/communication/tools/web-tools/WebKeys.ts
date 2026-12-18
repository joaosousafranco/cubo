import { Injectable } from '@nestjs/common';

import type { BrowserInput } from '../../../domain/models/Browser';

type NamedKey = { readonly code: string; readonly keyCode: number; readonly text?: string };

const ENTER: NamedKey = { code: 'Enter', keyCode: 13, text: '\r' };
const BACKSPACE: NamedKey = { code: 'Backspace', keyCode: 8 };

const NAMED: Readonly<Record<string, NamedKey>> = {
  Enter: ENTER,
  Tab: { code: 'Tab', keyCode: 9 },
  Escape: { code: 'Escape', keyCode: 27 },
  Backspace: BACKSPACE,
  Delete: { code: 'Delete', keyCode: 46 },
  Insert: { code: 'Insert', keyCode: 45 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  Home: { code: 'Home', keyCode: 36 },
  End: { code: 'End', keyCode: 35 },
  PageUp: { code: 'PageUp', keyCode: 33 },
  PageDown: { code: 'PageDown', keyCode: 34 },
  Space: { code: 'Space', keyCode: 32, text: ' ' },
  ...Object.fromEntries(
    Array.from({ length: 12 }, (_, index) => [
      `F${index + 1}`,
      { code: `F${index + 1}`, keyCode: 112 + index },
    ]),
  ),
};

const MODIFIERS: Readonly<Record<string, number>> = {
  Alt: 1,
  Control: 2,
  Ctrl: 2,
  Meta: 4,
  Cmd: 4,
  Shift: 8,
};

type PressedKey = NamedKey & { readonly key: string };

/** Keys as the floor browser's page feels them: each going down and coming up. */
@Injectable()
export class WebKeys {
  /** Enter, pressed. */
  readonly enter = this.strokes({ key: 'Enter', ...ENTER }, 0);
  /** Backspace, pressed. */
  readonly backspace = this.strokes({ key: 'Backspace', ...BACKSPACE }, 0);

  /**
   * A key, or a combination such as `Control+a` or `Shift+Tab`, as the page feels it: the key going down and coming
   * up. Undefined for a key it does not know.
   */
  keyStrokes(combination: string): BrowserInput[] | undefined {
    const parts = combination.trim().split(/\+(?=.)/);
    const last = parts.splice(-1).join('');
    let modifiers = 0;
    for (const part of parts) {
      const bit = MODIFIERS[part];
      if (bit === undefined) return undefined;
      modifiers |= bit;
    }
    const named = NAMED[last];
    if (named) return this.strokes({ key: last === 'Space' ? ' ' : last, ...named }, modifiers);
    return [...last].length === 1
      ? this.strokes(this.characterKey(last, (modifiers & 8) !== 0), modifiers)
      : undefined;
  }

  /** One printable character as a key: its code and key code where it has them. */
  private characterKey(character: string, shifted: boolean): PressedKey {
    if (/^[a-z]$/i.test(character)) {
      const key = shifted ? character.toUpperCase() : character;
      return {
        key,
        code: `Key${character.toUpperCase()}`,
        keyCode: character.toUpperCase().charCodeAt(0),
        text: key,
      };
    }
    if (/^\d$/.test(character))
      return {
        key: character,
        code: `Digit${character}`,
        keyCode: character.charCodeAt(0),
        text: character,
      };
    return { key: character, code: '', keyCode: 0, text: character };
  }

  private strokes(key: PressedKey, modifiers: number): BrowserInput[] {
    // With Control, Alt or Meta held, a key is a shortcut and types nothing.
    const text = modifiers & 7 ? undefined : key.text;
    const base = { key: key.key, code: key.code, keyCode: key.keyCode, modifiers };
    return [
      { kind: 'key', type: 'keyDown', ...base, ...(text ? { text } : {}) },
      { kind: 'key', type: 'keyUp', ...base },
    ];
  }
}
