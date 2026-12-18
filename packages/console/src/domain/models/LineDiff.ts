export type DiffLine = { readonly kind: 'same' | 'added' | 'removed'; readonly text: string };

const MAX_CELLS = 250_000;

/** The lines that changed between two texts. */
export class LineDiff {
  /** The lines that changed between two texts, by longest common subsequence; very large texts are shown whole. */
  lineDiff(oldText: string | undefined, newText: string): DiffLine[] {
    return this.diffLines(this.linesOf(oldText), this.linesOf(newText));
  }

  /** The lines that changed between two lists of lines. */
  diffLines(before: readonly string[], after: readonly string[]): DiffLine[] {
    const matches =
      before.length * after.length > MAX_CELLS ? [] : this.matchingLines(before, after);
    const stops: [number, number][] = [...matches, [before.length, after.length]];
    const lines: DiffLine[] = [];
    let i = 0;
    let j = 0;
    for (const [matchI, matchJ] of stops) {
      lines.push(
        ...before.slice(i, matchI).map(this.as('removed')),
        ...after.slice(j, matchJ).map(this.as('added')),
      );
      lines.push(...before.slice(matchI, matchI + 1).map(this.as('same')));
      i = matchI + 1;
      j = matchJ + 1;
    }
    return lines;
  }

  /** Pairs of line numbers that stay the same, in order. */
  private matchingLines(before: readonly string[], after: readonly string[]): [number, number][] {
    const width = after.length + 1;
    // The row past the last line is left out: reading it gives undefined, which counts as no common lines.
    const common = new Uint32Array(before.length * width);
    const cell = (i: number, j: number): number => common[i * width + j] ?? 0;
    for (let i = before.length - 1; i >= 0; i--) {
      for (let j = after.length - 1; j >= 0; j--) {
        common[i * width + j] =
          before[i] === after[j]
            ? cell(i + 1, j + 1) + 1
            : Math.max(cell(i + 1, j), cell(i, j + 1));
      }
    }
    const matches: [number, number][] = [];
    let i = 0;
    let j = 0;
    while (i < before.length && j < after.length) {
      if (before[i] === after[j]) {
        matches.push([i, j]);
        i++;
        j++;
      } else if (cell(i, j + 1) >= cell(i + 1, j)) {
        j++;
      } else {
        i++;
      }
    }
    return matches;
  }

  private linesOf(text: string | undefined): string[] {
    return text ? text.split('\n') : [];
  }

  private as(kind: DiffLine['kind']): (text: string) => DiffLine {
    return (text) => ({ kind, text });
  }
}
