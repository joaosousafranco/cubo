import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ToolCatalogue } from './ToolCatalogue';

/** The edits apart at which a name looks like another, and fewer for a short entry: two edits turn any `gh` into any `jq`. */
export const LOOK_ALIKE_DISTANCE = 2;

/** Finds the names and ids that pass for a tool the catalogue knows, so the card can say *Looks like …*. */
@Injectable()
export class LookAlikes {
  constructor(private readonly catalogue: ToolCatalogue) {}

  /**
   * The catalogue tools that the proposed name, or any of its package ids, looks like. A name the catalogue has is
   * that tool, and any id the agent supplies that is not the catalogue's own for it makes the proposal pass for the
   * tool without being it: the tool is named.
   */
  of(name: string, ids: readonly string[]): readonly string[] {
    const known = this.catalogue.find(name);
    if (known) {
      const own = Object.values(known.packages).map((id) => id.toLowerCase());
      return ids.some((id) => !own.includes(id.toLowerCase())) ? [known.name] : [];
    }
    const proposed = [name, ...ids].map((text) => text.toLowerCase());
    return this.catalogue
      .all()
      .filter((tool) => {
        const known = [tool.name, ...Object.values(tool.packages)].map((text) =>
          text.toLowerCase(),
        );
        return proposed.some((candidate) =>
          known.some((entry) => candidate !== entry && this.looksLike(candidate, entry)),
        );
      })
      .map((tool) => tool.name);
  }

  private looksLike(candidate: string, entry: string): boolean {
    const folded = this.fold(candidate);
    const foldedEntry = this.fold(entry);
    return (
      this.distance(folded, foldedEntry) <= Math.min(LOOK_ALIKE_DISTANCE, foldedEntry.length - 1) ||
      candidate.split(/[-_.]/).some((part) => part === foldedEntry)
    );
  }

  /** Lower-cased, without the `-`, `_` and `.` a look-alike adds or drops. */
  private fold(text: string): string {
    return text.replace(/[-_.]/g, '');
  }

  /** The Damerau–Levenshtein distance (adjacent swaps count as one edit), kept row by row. */
  private distance(a: string, b: string): number {
    // Every index read below is inside its row, so the value is always there: `Number` only gives the index read its type.
    const at = (row: readonly number[], index: number): number => Number(row[index]);
    let beforePrevious: number[] = [];
    let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i += 1) {
      const row = [i];
      for (let j = 1; j <= b.length; j += 1) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let best = Math.min(at(previous, j) + 1, at(row, j - 1) + 1, at(previous, j - 1) + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          best = Math.min(best, at(beforePrevious, j - 2) + 1);
        }
        row.push(best);
      }
      beforePrevious = previous;
      previous = row;
    }
    return at(previous, b.length);
  }
}
