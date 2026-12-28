/**
 * Characters that show nothing or reorder what does: controls, format characters (zero-width, bidirectional, tags), line
 * and paragraph separators, lone surrogates, and the other characters Unicode says to ignore. The line feed and the tab
 * are controls, and are kept. Lone surrogates go in the same pass, so none joins another into a hidden character.
 */
const HIDDEN = /(?![\n\t])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu;

/** The same, and the blank Braille pattern, which draws nothing. */
const UNSEEN = /(?![\n\t])[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]/u;

/**
 * What a name Cubo shows may not hold when it is written, so it reads as what it is: controls, line breaks and the
 * characters that set the direction of text. A tab is a space to whoever reads it. Joined emoji, and Arabic or Hebrew
 * words, hold none of them.
 */
export const MISLEADING_IN_NAMES = /(?!\t)[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u;

/** Two or more lines in a row with nothing to read on them: they push what follows out of sight. */
const BLANK_RUN = /\n(?:[^\S\n]*\n){2,}/g;

/**
 * Text an agent or a package manager wrote, made safe to keep and to show: the characters that hide or reorder text and
 * the control characters are taken out, and a run of blank lines is one. A component draws the result as a text node, so
 * it never becomes markup, a link or one of Cubo's badges. An emoji joined from several shows as its parts.
 */
export class PlainTexts {
  /**
   * An emoji as Unicode recommends it, with the joiners, selectors and tags that make it one. It needs the `v` flag, which
   * some browsers the console is built for lack (Safari 16, Firefox 115): those match nothing, so a joined emoji warns.
   * Built from a string: a literal with that flag is beyond the compile target.
   */
  private readonly emoji =
    'unicodeSets' in RegExp.prototype
      ? // biome-ignore lint/complexity/useRegexLiterals: the literal does not compile for ES2023, nor parse without the flag
        new RegExp('\\p{RGI_Emoji}', 'gv')
      : /(?!)/g;

  clean(text: string): string {
    return text.replace(HIDDEN, '').replace(BLANK_RUN, '\n\n').trim();
  }

  /** Whether a text holds what would not show or would read in another order: a command with it is refused, not cleaned. */
  hides(text: string): boolean {
    return UNSEEN.test(text);
  }

  /**
   * The same for words someone reads: an emoji hides nothing, and neither does the line end Windows writes. Each emoji
   * leaves a space, so what stood around it never joins into one character.
   */
  hidesInWords(text: string): boolean {
    return this.hides(text.replaceAll('\r\n', '\n').replace(this.emoji, ' '));
  }
}
