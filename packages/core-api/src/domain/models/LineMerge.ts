import { Injectable } from '@nestjs/common';

/** The most edits the office looks for between two texts before it gives up merging them line by line. */
export const MAX_EDITS = 2000;

/** A stretch of the base, from `start` up to (not including) `end`, that one side replaced with `lines`. */
export type Hunk = {
  readonly start: number;
  readonly end: number;
  readonly lines: readonly string[];
};

type Pair = readonly [number, number];

type SideHunk = Hunk & { readonly side: 0 | 1 };

/** Merges two sets of line changes to one text, as a three-way merge does. */
@Injectable()
export class LineMerge {
  /** A text's lines, each with its own line ending, so joining them gives the text back byte for byte. */
  linesOf(text: string): string[] {
    return text === '' ? [] : text.split(/(?<=\n)/);
  }

  /**
   * What one side changed of the base, as stretches of the base it replaced, in order; undefined when the two differ by more
   * than `maxEdits` lines, which the office does not merge line by line.
   */
  hunksOf(
    base: readonly string[],
    side: readonly string[],
    maxEdits = MAX_EDITS,
  ): Hunk[] | undefined {
    const pairs = this.matchingLines(base, side, maxEdits);
    if (!pairs) return undefined;
    const hunks: Hunk[] = [];
    let a = 0;
    let b = 0;
    for (const [x, y] of [...pairs, [base.length, side.length] as const]) {
      if (x > a || y > b) hunks.push({ start: a, end: x, lines: side.slice(b, y) });
      a = x + 1;
      b = y + 1;
    }
    return hunks;
  }

  /**
   * Merges two sides' changes of the same base, line by line: changes to different lines both apply; changes to the same
   * or touching lines conflict, unless both sides made the very same change. Undefined on a conflict.
   */
  mergeLines(base: string, ours: string, theirs: string, maxEdits = MAX_EDITS): string | undefined {
    if (ours === theirs || theirs === base) return ours;
    if (ours === base) return theirs;
    const original = this.linesOf(base);
    const mine = this.hunksOf(original, this.linesOf(ours), maxEdits);
    const yours = this.hunksOf(original, this.linesOf(theirs), maxEdits);
    if (!mine || !yours) return undefined;
    const all: SideHunk[] = [
      ...mine.map((hunk): SideHunk => ({ ...hunk, side: 0 })),
      ...yours.map((hunk): SideHunk => ({ ...hunk, side: 1 })),
    ].sort((x, y) => x.start - y.start || x.end - y.end);
    const out: string[] = [];
    let cursor = 0;
    for (const group of this.groupsOf(all)) {
      const chosen =
        new Set(group.map((hunk) => hunk.side)).size === 1 ? group : this.sameChange(group);
      if (!chosen) return undefined;
      for (const hunk of chosen) {
        out.push(...original.slice(cursor, hunk.start), ...hunk.lines);
        cursor = hunk.end;
      }
    }
    out.push(...original.slice(cursor));
    return out.join('');
  }

  /** Hunks in runs that overlap or touch, in order: a run with both sides' hunks is where they might conflict. */
  private groupsOf(sorted: readonly SideHunk[]): SideHunk[][] {
    const groups: SideHunk[][] = [];
    let end = -1;
    for (const hunk of sorted) {
      const last = groups.at(-1);
      if (last && hunk.start <= end) {
        last.push(hunk);
        end = Math.max(end, hunk.end);
      } else {
        groups.push([hunk]);
        end = hunk.end;
      }
    }
    return groups;
  }

  /** Both sides' hunks of a group, when they are one and the same change: it applies once. */
  private sameChange(group: readonly SideHunk[]): readonly SideHunk[] | undefined {
    const [first, second, ...more] = group;
    if (!first || !second || more.length > 0) return undefined;
    const same =
      first.start === second.start &&
      first.end === second.end &&
      first.lines.join('') === second.lines.join('');
    return same ? [first] : undefined;
  }

  /**
   * The lines both texts share, as pairs of their positions, in order: the longest such run, found with Myers' algorithm,
   * after the start and end they share are set aside. Undefined beyond `maxEdits` edits.
   */
  private matchingLines(
    a: readonly string[],
    b: readonly string[],
    maxEdits: number,
  ): Pair[] | undefined {
    let head = 0;
    while (head < a.length && head < b.length && a[head] === b[head]) head++;
    let tail = 0;
    while (
      tail < a.length - head &&
      tail < b.length - head &&
      a[a.length - 1 - tail] === b[b.length - 1 - tail]
    )
      tail++;
    const middle = this.myers(
      a.slice(head, a.length - tail),
      b.slice(head, b.length - tail),
      maxEdits,
    );
    if (!middle) return undefined;
    const pairs: Pair[] = [];
    for (let i = 0; i < head; i++) pairs.push([i, i]);
    for (const [x, y] of middle) pairs.push([x + head, y + head]);
    for (let i = tail; i > 0; i--) pairs.push([a.length - i, b.length - i]);
    return pairs;
  }

  private myers(a: readonly string[], b: readonly string[], maxEdits: number): Pair[] | undefined {
    const n = a.length;
    const m = b.length;
    const offset = n + m + 1;
    const v = new Array<number>(2 * offset + 1).fill(0);
    const at = (k: number) => Number(v[offset + k]);
    // Each step keeps the furthest points before it, for k from -d - 1 to d + 1: enough to walk back.
    const trace: number[][] = [];
    for (let d = 0; d <= Math.min(n + m, maxEdits); d++) {
      trace.push(v.slice(offset - d - 1, offset + d + 2));
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? at(k + 1) : at(k - 1) + 1;
        let y = x - k;
        while (x < n && y < m && a[x] === b[y]) {
          x++;
          y++;
        }
        v[offset + k] = x;
        if (x >= n && y >= m) return this.walkBack(trace, n, m);
      }
    }
    return undefined;
  }

  private walkBack(trace: readonly (readonly number[])[], n: number, m: number): Pair[] {
    const pairs: Pair[] = [];
    let x = n;
    let y = m;
    for (const [d, step] of [...trace.entries()].reverse()) {
      const at = (k: number) => Number(step[k + d + 1]);
      const k = x - y;
      const previousK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
      const previousX = d === 0 ? 0 : at(previousK);
      const previousY = d === 0 ? 0 : previousX - previousK;
      while (x > previousX && y > previousY) {
        x--;
        y--;
        pairs.push([x, y]);
      }
      x = previousX;
      y = previousY;
    }
    return pairs.reverse();
  }
}
