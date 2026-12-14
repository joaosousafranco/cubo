import type { DesignKind } from '#shared/kernel/Designs';

import { keptItem, localKey } from '../../adapters/LocalStore';

export const DOCK_PANES = ['terminal', 'browser', 'chat', 'people', 'apps', 'designs', 'presentations'] as const;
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

/** The most designs the Designs and Presentations panes keep open: opening one more closes the one opened first. */
export const MAX_DESIGN_TABS = 12;

export const DOCK_KEY = localKey('dock');
export const MIN_DOCK_WIDTH = 320;
/**
 * The least width at which the side pane names its sections. Measured in the browser with seven two-digit badges, the
 * named sections need 925px in Portuguese (840px in English); a little more is left for fonts that render wider.
 * Narrower, each section shows only its icon and badge, which fits all seven in the least width.
 */
export const DOCK_NAMES_WIDTH = 960;
export const DEFAULT_DOCK: DockState = { open: false, pane: 'terminal', width: 480, people: [], designs: [] };

/** The ids kept for a pane's tabs: strings, each once, the last ones opened. */
function ids(kept: unknown, max: number): string[] {
  const listed: unknown[] = Array.isArray(kept) ? kept : [];
  return [...new Set(listed.filter((id): id is string => typeof id === 'string'))].slice(-max);
}

/** The dock as the reader left it; the usual one when nothing, or nothing sensible, was kept. */
export function readDock(storage: Pick<Storage, 'getItem'>): DockState {
  try {
    const kept: unknown = JSON.parse(keptItem(storage, 'dock') ?? 'null');
    if (typeof kept !== 'object' || kept === null) return DEFAULT_DOCK;
    const open = 'open' in kept && kept.open === true;
    const pane = 'pane' in kept ? DOCK_PANES.find((candidate) => candidate === kept.pane) : undefined;
    const width = 'width' in kept && typeof kept.width === 'number' ? kept.width : DEFAULT_DOCK.width;
    const people = ids('people' in kept ? kept.people : undefined, MAX_PEOPLE_TABS);
    const person = 'person' in kept ? people.find((id) => id === kept.person) : undefined;
    const designs = ids('designs' in kept ? kept.designs : undefined, MAX_DESIGN_TABS);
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

export function writeDock(storage: Pick<Storage, 'setItem'>, dock: DockState): void {
  storage.setItem(DOCK_KEY, JSON.stringify(dock));
}

/** A width the dock can take: at least its least, and leaving the office at least as much room. */
export function dockWidth(width: number, windowWidth: number): number {
  return Math.round(Math.max(MIN_DOCK_WIDTH, Math.min(width, windowWidth - MIN_DOCK_WIDTH)));
}

/** Whether the side pane is wide enough to name its sections, rather than show only their icons and badges. */
export function dockShowsNames(width: number): boolean {
  return width >= DOCK_NAMES_WIDTH;
}

/** The dock opened on a person's tab in the People pane: their tab if it is open, else a new one. */
export function withPerson(dock: DockState, staffId: string): DockState {
  const people = dock.people.includes(staffId) ? dock.people : [...dock.people, staffId].slice(-MAX_PEOPLE_TABS);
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

/** The dock with a design's tab, without opening it or changing the tab shown. */
export function addDesign(dock: DockState, designId: string): DockState {
  if (dock.designs.includes(designId)) return dock;
  const designs = [...dock.designs, designId].slice(-MAX_DESIGN_TABS);
  const { design, deck, ...rest } = dock;
  return {
    ...rest,
    designs,
    ...(design && designs.includes(design) ? { design } : {}),
    ...(deck && designs.includes(deck) ? { deck } : {}),
  };
}

/** The dock opened on a design's tab, in the Designs pane for a mock-up, Presentations for a deck. */
export function withDesign(dock: DockState, designId: string, kind: DesignKind): DockState {
  const shown = kind === 'deck' ? { deck: designId } : { design: designId };
  return { ...addDesign(dock, designId), open: true, pane: designPane(kind), ...shown };
}

/** The dock without a design's tab; the tab next to it of the same kind is shown when it was the one shown. */
export function withoutDesign(dock: DockState, designId: string, siblings: readonly string[]): DockState {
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
