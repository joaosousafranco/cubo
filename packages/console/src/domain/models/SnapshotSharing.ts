import type { OfficeSnapshot } from '@cubo/contract/contract/OfficeSnapshot';

const idOf = (item: unknown): unknown =>
  typeof item === 'object' && item !== null && 'id' in item ? item.id : undefined;

const isRecord = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * How a new snapshot keeps what did not change: every slice and entity equal to the one before is the one before, so a
 * part of the page that reads only those draws nothing again.
 */
export class SnapshotSharing {
  /** Whether two values hold the same data; the same object is the same at once. */
  same(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true;
    if (Array.isArray(a) && Array.isArray(b))
      return a.length === b.length && a.every((item, index) => this.same(item, b[index]));
    if (!isRecord(a) || !isRecord(b)) return false;
    const before = Object.entries(a);
    const after = new Map(Object.entries(b));
    return (
      before.length === after.size &&
      before.every(([key, value]) => after.has(key) && this.same(value, after.get(key)))
    );
  }

  /** The next value, or the previous one when it holds the same data. */
  keepValue<T>(previous: T, next: T): T {
    return this.same(previous, next) ? previous : next;
  }

  /**
   * The next list, each item the previous one with its id (or at its place, when items have none) when unchanged; the
   * previous list itself when every item is.
   */
  keepList<T>(previous: readonly T[] | undefined, next: readonly T[]): readonly T[] {
    if (!previous) return next;
    const byId = new Map(previous.map((item, index) => [idOf(item) ?? index, item]));
    const items = next.map((item, index) => {
      const before = byId.get(idOf(item) ?? index);
      return before !== undefined && this.same(before, item) ? before : item;
    });
    return items.length === previous.length &&
      items.every((item, index) => item === previous[index])
      ? previous
      : items;
  }

  /** The next snapshot, sharing every slice and entity that did not change with the previous one. */
  keepSnapshot(previous: OfficeSnapshot | undefined, next: OfficeSnapshot): OfficeSnapshot {
    if (!previous) return next;
    const before = new Map<string, unknown>(Object.entries(previous));
    // Every field of the next snapshot, so a slice added to the contract is kept without naming it here.
    const slices = Object.entries(next).map(([key, value]: [string, unknown]) => [
      key,
      this.keepSlice(before.get(key), value),
    ]);
    // Each kept slice holds the same data as next's, so it stands in for it.
    const kept: OfficeSnapshot = Object.assign({}, next, Object.fromEntries(slices));
    // Every slice kept is the previous one by reference, so this compares references only.
    return this.keepValue(previous, kept);
  }

  /** A list kept item by item; any other value kept whole. */
  private keepSlice(previous: unknown, next: unknown): unknown {
    if (!Array.isArray(next)) return this.keepValue(previous, next);
    return this.keepList(Array.isArray(previous) ? previous : undefined, next);
  }
}
