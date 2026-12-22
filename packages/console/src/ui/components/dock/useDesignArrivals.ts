import type { DesignKind } from '@cubo/contract/kernel/Designs';
import { useEffect, useRef } from 'react';

import { useSnapshot } from '../../app/OfficeHooks';
import { useDock } from './DockControl';
import { addDesign, withDesign } from './DockState';

type Arrival = { readonly id: string; readonly kind: DesignKind };

/** Whether the user is typing: focus is in a text field, which a pane switch would pull them out of. */
function isTyping(): boolean {
  const focused = document.activeElement;
  return !!focused?.closest('input, textarea, [contenteditable]:not([contenteditable="false"])');
}

/**
 * Gives each mock-up or deck an agent draws, or draws again, its tab in the Designs or Presentations pane, as an agent's
 * browser tab shows there. One drawn on the floor the user is viewing also opens the dock on it (the newest, when
 * several arrive together), unless the user is typing. One drawn on another floor opens, once, when the user next
 * opens that floor. Those already drawn when the office opened stay in the list until opened.
 */
export function useDesignArrivals(floorId: string | undefined): void {
  const { designs } = useSnapshot();
  const { change } = useDock();
  const seen = useRef<ReadonlyMap<string, number>>(undefined);
  const away = useRef<ReadonlyMap<string, Arrival>>(new Map());
  useEffect(() => {
    const before = seen.current;
    seen.current = new Map(designs.map((design) => [design.id, design.version]));
    const arrived = before
      ? designs.filter((design) => (before.get(design.id) ?? 0) < design.version)
      : [];
    if (arrived.length > 0)
      change((now) => arrived.reduce((dock, design) => addDesign(dock, design.id), now));
    const newest = new Map(away.current);
    for (const design of arrived) newest.set(design.floorId, { id: design.id, kind: design.kind });
    const here = floorId ? newest.get(floorId) : undefined;
    if (floorId) newest.delete(floorId);
    away.current = newest;
    if (here && !isTyping()) change((now) => withDesign(now, here.id, here.kind));
  }, [designs, floorId, change]);
}
