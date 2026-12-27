/**
 * Characters that show nothing or reorder what does: controls, format characters (zero-width, bidirectional, tags), line
 * and paragraph separators, and the other characters Unicode says to ignore. The line feed is a control, and is kept.
 */
const HIDDEN = /(?!\n)[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;

/** Two or more lines in a row with nothing to read on them: they push what follows out of sight. */
const BLANK_RUN = /\n(?:[^\S\n]*\n){2,}/g;

/**
 * Text an agent or a package manager wrote, made safe to show on a card: the characters that hide or reorder text and the
 * control characters are taken out, and a run of blank lines is one. A component draws the result as a text node, so it
 * never becomes markup, a link or one of Cubo's badges. An emoji joined from several shows as its parts.
 */
export class PlainTexts {
  clean(text: string): string {
    return text.replace(HIDDEN, '').replace(BLANK_RUN, '\n\n').trim();
  }
}
