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
    const kept: OfficeSnapshot = {
      floors: this.keepList(previous.floors, next.floors),
      staff: this.keepList(previous.staff, next.staff),
      agentTypes: this.keepList(previous.agentTypes, next.agentTypes),
      harnesses: this.keepList(previous.harnesses, next.harnesses),
      tasks: this.keepList(previous.tasks, next.tasks),
      settings: this.keepValue(previous.settings, next.settings),
      notices: this.keepList(previous.notices, next.notices),
      terminals: this.keepList(previous.terminals, next.terminals),
      browserTabs: this.keepList(previous.browserTabs, next.browserTabs),
      floorChats: this.keepList(previous.floorChats, next.floorChats),
      rules: this.keepList(previous.rules, next.rules),
      acting: this.keepList(previous.acting, next.acting),
      leadLog: this.keepList(previous.leadLog, next.leadLog),
      connectors: this.keepList(previous.connectors, next.connectors),
      skills: this.keepList(previous.skills, next.skills),
      ...(next.workshops ? { workshops: this.keepList(previous.workshops, next.workshops) } : {}),
      playbooks: this.keepList(previous.playbooks, next.playbooks),
      notebook: this.keepList(previous.notebook, next.notebook),
      spec: this.keepList(previous.spec, next.spec),
      specChanges: this.keepList(previous.specChanges, next.specChanges),
      scripts: this.keepList(previous.scripts, next.scripts),
      skillSources: this.keepList(previous.skillSources, next.skillSources),
      apps: this.keepList(previous.apps, next.apps),
      visitors: this.keepList(previous.visitors, next.visitors),
      designs: this.keepList(previous.designs, next.designs),
    };
    // Every slice kept is the previous one by reference, so this compares references only.
    return this.keepValue(previous, kept);
  }
}
