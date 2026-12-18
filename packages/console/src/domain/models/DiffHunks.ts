import type { DiffLine, LineDiff } from './LineDiff';

/** A line of a hunk, with its number in the file before (removed, same) and after (added, same). */
export type HunkLine = DiffLine & { readonly before?: number; readonly after?: number };

/** A run of changed lines with the unchanged lines around them, as a diff shows it. */
export type Hunk = {
  readonly beforeStart: number;
  readonly afterStart: number;
  readonly lines: readonly HunkLine[];
};

/** The most cells of the line table compared: past it the change is too large to show here. */
export const MAX_DIFF_CELLS = 4_000_000;

/** The hunks of a change between two texts, as a diff shows them. */
export class DiffHunks {
  constructor(private readonly lineDiff: LineDiff) {}

  private lines(text: string): string[] {
    const normal = text.replaceAll('\r\n', '\n');
    if (normal === '') return [];
    return (normal.endsWith('\n') ? normal.slice(0, -1) : normal).split('\n');
  }

  /**
   * The hunks that turn `before` into `after`, each with up to `context` unchanged lines around its changes; undefined when
   * the part that changed is too large to compare. The lines both texts begin and end with are set apart first, so a small
   * edit to a large file stays quick.
   */
  diffHunks(before: string, after: string, context = 3): Hunk[] | undefined {
    const a = this.lines(before);
    const b = this.lines(after);
    let head = 0;
    while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
    let tail = 0;
    while (
      tail < a.length - head &&
      tail < b.length - head &&
      a[a.length - 1 - tail] === b[b.length - 1 - tail]
    )
      tail += 1;
    const middleA = a.slice(head, a.length - tail);
    const middleB = b.slice(head, b.length - tail);
    if ((middleA.length + 1) * (middleB.length + 1) > MAX_DIFF_CELLS) return undefined;
    const all = [
      ...a.slice(0, head).map((text) => this.same(text)),
      ...this.lineDiff.diffLines(middleA, middleB),
      ...a.slice(a.length - tail).map((text) => this.same(text)),
    ];

    // Number every line, then keep the changes and their context.
    let lineBefore = 1;
    let lineAfter = 1;
    const numbered: HunkLine[] = all.map((line) => ({
      ...line,
      ...(line.kind === 'added' ? {} : { before: lineBefore++ }),
      ...(line.kind === 'removed' ? {} : { after: lineAfter++ }),
    }));
    const keep = numbered.map(() => false);
    numbered.forEach((line, i) => {
      if (line.kind === 'same') return;
      for (
        let k = Math.max(0, i - context);
        k <= Math.min(numbered.length - 1, i + context);
        k += 1
      )
        keep[k] = true;
    });
    const hunks: Hunk[] = [];
    let current: HunkLine[] = [];
    const close = () => {
      if (current.length === 0) return;
      hunks.push({
        beforeStart: this.startOf(current, 'before'),
        afterStart: this.startOf(current, 'after'),
        lines: current,
      });
      current = [];
    };
    numbered.forEach((line, i) => {
      if (keep[i]) current.push(line);
      else close();
    });
    close();
    return hunks;
  }

  /** Where a hunk starts in one side: its first line there, or 0 when that side has none (a new or emptied file). */
  private startOf(lines: readonly HunkLine[], side: 'before' | 'after'): number {
    return lines.find((line) => line[side] !== undefined)?.[side] ?? 0;
  }

  private same(text: string): DiffLine {
    return { kind: 'same', text };
  }
}
