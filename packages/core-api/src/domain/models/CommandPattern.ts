/** What ends a line: nothing a `*` stands for runs past it. */
const LINE_END = /[\n\r\u2028\u2029]/;

/**
 * A command pattern ready to be matched: the pieces that `*` stands between, each looked for at the first place it fits
 * after the one before it. No piece is looked for twice in a line, so the work grows with the line's length, not with its
 * square.
 */
export class CommandPattern {
  private readonly pieces: readonly RegExp[];

  /** Each piece as the source of a regular expression that matches it, whatever the case. */
  constructor(sources: readonly string[]) {
    this.pieces = sources.map((source) => new RegExp(source, 'gi'));
  }

  /** Whether some line of a text holds every piece, in order. */
  test(text: string): boolean {
    return text.split(LINE_END).some((line) => this.holds(line));
  }

  /** Where the first place a piece fits at or after `from` ends; nothing where it fits nowhere. */
  protected find(piece: RegExp, line: string, from: number): number | undefined {
    piece.lastIndex = from;
    return piece.test(line) ? piece.lastIndex : undefined;
  }

  private holds(line: string): boolean {
    let from = 0;
    return this.pieces.every((piece) => {
      const end = this.find(piece, line, from);
      from = end ?? from;
      return end !== undefined;
    });
  }
}
