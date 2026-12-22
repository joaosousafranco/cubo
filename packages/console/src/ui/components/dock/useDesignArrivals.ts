import type { DesignKind } from '@cubo/contract/kernel/Designs';
import { useEffect, useRef } from 'react';

import { useSnapshot } from '../../app/OfficeHooks';
import { useDock } from './DockControl';
import { addDesign, type DockState, designPane, withDesign } from './DockState';

type Arrival = { readonly id: string; readonly kind: DesignKind };

/** Whether the user is typing: focus is in a text field, which a pane switch would pull them out of. */
function isTyping(): boolean {
  const focused = document.activeElement;
  return !!focused?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])');
}

/** Whether a remembered design still needs opening: its tab is still there, and it is not already the one shown. */
function shouldOpen(dock: DockState, design: Arrival): boolean {
  if (!dock.designs.includes(design.id)) return false;
  const shown = design.kind === 'deck' ? dock.deck : dock.design;
  return !(dock.open && dock.pane === designPane(design.kind) && shown === design.id);
}

/**
 * Gives each mock-up or deck an agent draws, or draws again, its tab in the Designs or Presentations pane, as an agent's
 * browser tab shows there. One drawn on the floor the user is viewing also opens the dock on it (the newest, when
 * several arrive together). A design arriving while the user types gets its tab only: the open is dropped, not kept for
 * later. One drawn on another floor opens, once, when the user next opens that floor, unless it was deleted or its tab
 * closed meanwhile, or it already shows. Each floor keeps its own most recent tabs. Those already drawn when the office
 * opened stay in the list until opened.
 */
export function useDesignArrivals(floorId: string | undefined): void {
  const { designs } = useSnapshot();
  const { change } = useDock();
  const seen = useRef<ReadonlyMap<string, number>>(undefined);
  const away = useRef<ReadonlyMap<string, Arrival>>(new Map());
  useEffect(() => {
    const before = seen.current;
    const drawn = new Set(designs.map((design) => design.id));
    const onFloorOf = (design: { readonly floorId: string }) =>
      designs.filter((other) => other.floorId === design.floorId).map((other) => other.id);
    seen.current = new Map(designs.map((design) => [design.id, design.version]));
    const arrived = before
      ? designs.filter((design) => (before.get(design.id) ?? 0) < design.version)
      : [];
    if (arrived.length > 0)
      change((now) =>
        arrived.reduce((dock, design) => addDesign(dock, design.id, onFloorOf(design)), now),
      );
    const newest = new Map([...away.current].filter(([, entry]) => drawn.has(entry.id)));
    for (const design of arrived) newest.set(design.floorId, { id: design.id, kind: design.kind });
    const here = floorId ? newest.get(floorId) : undefined;
    if (floorId) newest.delete(floorId);
    away.current = newest;
    if (here && !isTyping()) {
      const sameFloor = designs
        .filter((other) => other.floorId === floorId)
        .map((other) => other.id);
      change((now) =>
        shouldOpen(now, here) ? withDesign(now, here.id, here.kind, sameFloor) : now,
      );
    }
  }, [designs, floorId, change]);
}
