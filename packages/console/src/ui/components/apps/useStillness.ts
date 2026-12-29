import { autoUpdate } from '@floating-ui/dom';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/** How long a button has to keep its place on screen before a click on it counts. */
export const STILL_DELAY_MS = 500;

/**
 * Whether an element has kept its place on screen, for a button a click could land on by mistake just after something
 * moved it there: layout, a scroll, rows added or swapped, a dialog opening. Appearing counts as moving.
 *
 * The browser says when it may have moved (scroll, resize, and an observer of its own for layout), so nothing runs while
 * nothing moves. `isStill` looks at the place again, for a move not yet told.
 */
export function useStillness() {
  const [element, ref] = useState<HTMLElement | null>(null);
  const [still, setStill] = useState(false);
  const known = useRef(false);
  const place = useRef<DOMRect>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const settle = useCallback((value: boolean) => {
    known.current = value;
    setStill(value);
  }, []);

  const look = useCallback(
    (at: HTMLElement) => {
      const now = at.getBoundingClientRect();
      const before = place.current;
      if (before && before.x === now.x && before.y === now.y) return;
      place.current = now;
      settle(false);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => settle(true), STILL_DELAY_MS);
    },
    [settle],
  );

  useLayoutEffect(() => {
    if (!element) return;
    const stop = autoUpdate(element, element, () => look(element));
    return () => {
      stop();
      clearTimeout(timer.current);
      place.current = undefined;
      settle(false);
    };
  }, [element, look, settle]);

  const isStill = (at: HTMLElement) => {
    look(at);
    return known.current;
  };

  return { ref, still, isStill };
}
