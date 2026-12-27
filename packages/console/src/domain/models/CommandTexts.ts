/** From this many spaces or tabs in a row, a run is said rather than drawn: it would push what follows out of sight. */
export const LONG_SPACE_RUN = 20;

/** A piece of a command: its own text, or what stands there and would not be read as it is. */
export type CommandPart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'char'; readonly code: string }
  | { readonly kind: 'blankLines' | 'spaces'; readonly count: number };

/**
 * In this order: a character that shows nothing, reorders text or looks like a space a shell does not split on; two or more
 * empty lines; a long run of spaces.
 */
const UNSEEN = new RegExp(
  '((?![\\n\\t ])[\\p{Cc}\\p{Cf}\\p{Co}\\p{Cn}\\p{Cs}\\p{Z}\\p{Default_Ignorable_Code_Point}\\u2800])' +
    '|(?<=\\n)((?:[ \\t]*\\n){2,})' +
    `|([ \\t]{${LONG_SPACE_RUN},})`,
  'gu',
);

/**
 * A command someone is asked to allow, in parts, so that what the card shows is never read differently from what runs.
 * Nothing is taken out: what would not show is named where it stands.
 */
export class CommandTexts {
  parts(command: string): readonly CommandPart[] {
    const parts: CommandPart[] = [];
    let from = 0;
    for (const found of command.matchAll(UNSEEN)) {
      const [whole, char, blank] = found;
      if (found.index > from) parts.push({ kind: 'text', text: command.slice(from, found.index) });
      from = found.index + whole.length;
      if (char !== undefined) parts.push({ kind: 'char', code: this.codeOf(char) });
      else if (blank !== undefined) {
        // The last line feed stays text, so what follows starts on its own line, as it does when run.
        parts.push({ kind: 'blankLines', count: blank.split('\n').length - 1 });
        from -= 1;
      } else parts.push({ kind: 'spaces', count: whole.length });
    }
    if (from < command.length) parts.push({ kind: 'text', text: command.slice(from) });
    return parts;
  }

  private codeOf(char: string): string {
    return `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`;
  }
}
