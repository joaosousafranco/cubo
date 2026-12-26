/** Ranges of UTF-16 code units (all of them in the basic plane) that hide or reorder text: zero-width and bidirectional controls, the byte-order mark. */
const HIDDEN: readonly (readonly [number, number])[] = [
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x2069],
  [0x061c, 0x061c],
  [0xfeff, 0xfeff],
];
const LINE_BREAK = 0x0a;

/**
 * Text an agent or a package manager wrote, made safe to show on a card: the characters that hide or reorder text and the
 * control characters are taken out. A component draws the result as a text node, so it never becomes markup, a link or one
 * of Cubo's badges.
 */
export class PlainTexts {
  clean(text: string): string {
    return [...text]
      .filter((character) => this.shows(character.charCodeAt(0)))
      .join('')
      .trim();
  }

  private shows(code: number): boolean {
    if (code === LINE_BREAK) return true;
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false;
    return !HIDDEN.some(([from, to]) => code >= from && code <= to);
  }
}
