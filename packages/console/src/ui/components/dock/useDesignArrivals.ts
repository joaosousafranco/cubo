import { useEffect, useRef } from 'react';

import { useSnapshot } from '../../app/OfficeHooks';
import { useDock } from './DockControl';
import { addDesign } from './DockState';

/**
 * Gives each mock-up or deck an agent draws on the floor, or draws again, its tab in the Designs pane, as an agent's
 * browser tab shows in the Browser pane. Those already drawn when the office opened stay in the list until opened.
 */
export function useDesignArrivals(floorId: string | undefined): void {
  const { designs } = useSnapshot();
  const { change } = useDock();
  const seen = useRef<ReadonlyMap<string, number>>(undefined);
  useEffect(() => {
    const before = seen.current;
    seen.current = new Map(designs.map((design) => [design.id, design.version]));
    if (!before) return;
    const arrived = designs.filter(
      (design) => design.floorId === floorId && (before.get(design.id) ?? 0) < design.version,
    );
    if (arrived.length > 0)
      change((now) => arrived.reduce((dock, design) => addDesign(dock, design.id), now));
  }, [designs, floorId, change]);
}
