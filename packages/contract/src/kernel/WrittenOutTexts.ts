/** The scripts whose words may need a joiner between two letters. */
const JOINING_SCRIPTS = [
  'Arab',
  'Beng',
  'Deva',
  'Gujr',
  'Guru',
  'Khmr',
  'Knda',
  'Mlym',
  'Mong',
  'Mymr',
  'Nkoo',
  'Orya',
  'Sinh',
  'Syrc',
  'Taml',
  'Telu',
  'Thaa',
]
  .map((script) => String.raw`\p{scx=${script}}`)
  .join('');
/**
 * The first group is what is kept: an emoji, a new line, a tab, and a joiner between letters that may need it. Built from
 * a string: a literal with the `v` flag is beyond the compile target.
 */
const UNSEEN = String.raw`(\p{RGI_Emoji}|\r\n|[\n\t]|(?<=[[\p{L}\p{M}]&&[${JOINING_SCRIPTS}]])[\u200C\u200D](?=[\p{L}&&[${JOINING_SCRIPTS}]]))|[\p{Cc}\p{Default_Ignorable_Code_Point}\u2028\u2029]`;

/** For a browser without the `v` flag: joiners and selectors are all written out, the ones of an emoji too. */
const UNSEEN_WITHOUT_SETS = /(\r\n|[\n\t])|[\p{Cc}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;

/**
 * Text someone reads before they act on it, with the characters that show as nothing, or turn the text around them,
 * written out as `\uXXXX`, so what is read is what is there. For display: what is kept and matched stays as written.
 */
export class WrittenOutTexts {
  private readonly unseen =
    'unicodeSets' in RegExp.prototype ? new RegExp(UNSEEN, 'gv') : UNSEEN_WITHOUT_SETS;

  writtenOut(text: string): string {
    return text.replace(this.unseen, (mark, kept?: string) => kept ?? this.escapeOf(mark));
  }

  /**
   * A name as Cubo writes it inside its own quotation marks: on one line, and with none of those marks, so it cannot
   * close the quotes and go on as Cubo's words.
   */
  quotable(name: string): string {
    return this.writtenOut(name)
      .replace(/\t/g, ' ')
      .replace(/[\n\r]/g, (mark) => this.escapeOf(mark))
      .replace(/["\u201C\u201D\u201F\uFF02]/g, "'");
  }

  private escapeOf(mark: string): string {
    const code = mark.codePointAt(0)!;
    const hex = code.toString(16);
    return code > 0xffff ? `\\u{${hex}}` : `\\u${hex.padStart(4, '0')}`;
  }
}
