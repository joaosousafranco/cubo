import type { DesignKind } from '@cubo/contract/kernel/Designs';

export const DOCK_PANES = [
  'terminal',
  'browser',
  'chat',
  'people',
  'apps',
  'designs',
  'presentations',
] as const;
export type DockPane = (typeof DOCK_PANES)[number];

export type DockState = {
  readonly open: boolean;
  readonly pane: DockPane;
  readonly width: number;
  /** The people open as tabs of the People pane, by staff id, in the order they were opened. */
  readonly people: readonly string[];
  /** The person whose tab is shown; none means the newest. */
  readonly person?: string;
  /**
   * The mock-ups and decks open as tabs, by id, in the order they were opened: the mock-ups in the Designs pane, the
   * decks in the Presentations pane.
   */
  readonly designs: readonly string[];
  /** The mock-up whose tab the Designs pane shows; none means the newest. */
  readonly design?: string;
  /** The deck whose tab the Presentations pane shows; none means the newest. */
  readonly deck?: string;
  /** The app whose tab the Apps pane shows, by id; none means the first on the floor. */
  readonly app?: string;
};

/** The most people the People pane keeps open: opening one more closes the one opened first. */
export const MAX_PEOPLE_TABS = 12;

/**
 * The most designs of one floor the Designs and Presentations panes keep open: opening one more closes the one on that
 * floor opened first.
 */
export const MAX_DESIGN_TABS = 12;

/** The most design tabs, over every floor, the dock reads back from the browser. */
export const MAX_STORED_DESIGN_TABS = 120;

/** The name the dock is kept under in this browser. */
export const DOCK = 'dock';
export const MIN_DOCK_WIDTH = 320;
export const DEFAULT_DOCK: DockState = {
  open: false,
  pane: 'terminal',
  width: 480,
  people: [],
  designs: [],
};

/** The ids kept for a pane's tabs: strings, each once, the last ones opened. */
function ids(kept: unknown, max: number): string[] {
  const listed: unknown[] = Array.isArray(kept) ? kept : [];
  return [...new Set(listed.filter((id): id is string => typeof id === 'string'))].slice(-max);
}

/** The dock as the reader left it (`stored`); the usual one when nothing, or nothing sensible, was kept. */
export function readDock(stored: string | null): DockState {
  try {
    const kept: unknown = JSON.parse(stored ?? 'null');
    if (typeof kept !== 'object' || kept === null) return DEFAULT_DOCK;
    const open = 'open' in kept && kept.open === true;
    const pane =
      'pane' in kept ? DOCK_PANES.find((candidate) => candidate === kept.pane) : undefined;
    const width =
      'width' in kept && typeof kept.width === 'number' ? kept.width : DEFAULT_DOCK.width;
    const people = ids('people' in kept ? kept.people : undefined, MAX_PEOPLE_TABS);
    const person = 'person' in kept ? people.find((id) => id === kept.person) : undefined;
    const designs = ids('designs' in kept ? kept.designs : undefined, MAX_STORED_DESIGN_TABS);
    const design = 'design' in kept ? designs.find((id) => id === kept.design) : undefined;
    const deck = 'deck' in kept ? designs.find((id) => id === kept.deck) : undefined;
    const app = 'app' in kept && typeof kept.app === 'string' ? kept.app : undefined;
    return {
      open,
      pane: pane ?? DEFAULT_DOCK.pane,
      width: Math.max(MIN_DOCK_WIDTH, width),
      people,
      ...(person ? { person } : {}),
      designs,
      ...(design ? { design } : {}),
      ...(deck ? { deck } : {}),
      ...(app ? { app } : {}),
    };
  } catch {
    return DEFAULT_DOCK;
  }
}

/** A width the dock can take: at least its least, and leaving the office at least as much room. */
export function dockWidth(width: number, windowWidth: number): number {
  return Math.round(Math.max(MIN_DOCK_WIDTH, Math.min(width, windowWidth - MIN_DOCK_WIDTH)));
}

/**
 * Whether the side pane names its sections: when the named sections, measured, fit in the width their row has. Before
 * the named sections were measured (a width of 0), it shows only their icons and badges, which fit in the least width.
 */
export function namesFit(available: number, needed: number): boolean {
  return needed > 0 && needed <= available;
}

/** The dock opened on a person's tab in the People pane: their tab if it is open, else a new one. */
export function withPerson(dock: DockState, staffId: string): DockState {
  const people = dock.people.includes(staffId)
    ? dock.people
    : [...dock.people, staffId].slice(-MAX_PEOPLE_TABS);
  return { ...dock, open: true, pane: 'people', people, person: staffId };
}

/** The dock without a person's tab; the tab next to it is shown when it was the one shown. */
export function withoutPerson(dock: DockState, staffId: string): DockState {
  const at = dock.people.indexOf(staffId);
  const people = dock.people.filter((id) => id !== staffId);
  const { person: shown, ...rest } = dock;
  const person = shown === staffId ? (people[at] ?? people[at - 1]) : shown;
  return { ...rest, people, ...(person ? { person } : {}) };
}

/** The pane a design shows in: a mock-up in Designs, a deck in Presentations. */
export const designPane = (kind: DesignKind): 'designs' | 'presentations' =>
  kind === 'deck' ? 'presentations' : 'designs';

/** The ids of the designs on a floor: what the tab cap counts, so a floor's tabs never push out another floor's. */
export const designIdsOn = (
  designs: readonly { readonly id: string; readonly floorId: string }[],
  floorId: string,
): readonly string[] =>
  designs.filter((design) => design.floorId === floorId).map((design) => design.id);

/**
 * The dock with a design's tab, without opening it or changing the tab shown. `sameFloor` is the ids of the designs
 * on the new tab's floor: the cap counts only that floor's tabs and closes that floor's oldest.
 */
export function addDesign(
  dock: DockState,
  designId: string,
  sameFloor: readonly string[],
): DockState {
  if (dock.designs.includes(designId)) return dock;
  const added = [...dock.designs, designId];
  const counted = added.filter((id) => sameFloor.includes(id));
  const dropped = new Set(counted.slice(0, -MAX_DESIGN_TABS));
  const designs = added.filter((id) => !dropped.has(id));
  const { design, deck, ...rest } = dock;
  return {
    ...rest,
    designs,
    ...(design && designs.includes(design) ? { design } : {}),
    ...(deck && designs.includes(deck) ? { deck } : {}),
  };
}

/** The dock opened on a design's tab, in the Designs pane for a mock-up, Presentations for a deck. */
export function withDesign(
  dock: DockState,
  designId: string,
  kind: DesignKind,
  sameFloor: readonly string[],
): DockState {
  const shown = kind === 'deck' ? { deck: designId } : { design: designId };
  return { ...addDesign(dock, designId, sameFloor), open: true, pane: designPane(kind), ...shown };
}

/** The dock without a design's tab; the tab next to it of the same kind is shown when it was the one shown. */
export function withoutDesign(
  dock: DockState,
  designId: string,
  siblings: readonly string[],
): DockState {
  const at = siblings.indexOf(designId);
  const left = siblings.filter((id) => id !== designId);
  const next = left[at] ?? left[at - 1];
  const designs = dock.designs.filter((id) => id !== designId);
  const { design, deck, ...rest } = dock;
  const keep = (shown: string | undefined) => (shown === designId ? next : shown);
  const kept = { design: keep(design), deck: keep(deck) };
  return {
    ...rest,
    designs,
    ...(kept.design ? { design: kept.design } : {}),
    ...(kept.deck ? { deck: kept.deck } : {}),
  };
}

/** The dock opened on an app's tab in the Apps pane. */
export function withApp(dock: DockState, appId: string): DockState {
  return { ...dock, open: true, pane: 'apps', app: appId };
}
