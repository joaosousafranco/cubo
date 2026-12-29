import { autoUpdate } from '@floating-ui/dom';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/** How long a button has to keep its place, with nothing over it, before a click on it counts. */
export const STILL_DELAY_MS = 500;

/** Where a button is looked at for something laid over it: its middle and near each corner, as parts of its size. */
const POINTS = [
  [0.5, 0.5],
  [0.05, 0.15],
  [0.95, 0.15],
  [0.05, 0.85],
  [0.95, 0.85],
] as const;

/** What can bring a layer over an element, or take one away, besides a change to the page: a press, and motion ending. */
const LAYER_EVENTS = ['pointerdown', 'transitionend', 'animationend'] as const;

/** Which of an element's points have something else on top of them. */
function coveredPoints(element: HTMLElement, place: DOMRect) {
  return POINTS.map(([across, down]) => {
    const top = document.elementFromPoint(
      place.x + place.width * across,
      place.y + place.height * down,
    );
    return top !== null && !element.contains(top);
  });
}

/** Whether a press inside an element's rectangle went to something else laid over it. */
function pressedOver(element: HTMLElement, { target, clientX, clientY }: MouseEvent) {
  const place = element.getBoundingClientRect();
  const inside =
    clientX >= place.left &&
    clientX < place.right &&
    clientY >= place.top &&
    clientY < place.bottom;
  return inside && target instanceof Node && !element.contains(target);
}

/**
 * Whether an element has kept its place on screen with nothing newly taken from over it, for a button a click could land
 * on by mistake: just after something moved it there (layout, a scroll, rows added or swapped, a dialog opening),
 * stopped covering it (a notice or a dialog closing), or was pressed where it lay over it. Appearing counts as moving.
 *
 * While it is in view, the browser says when to look (scroll, resize, layout, changes to the page, a press, motion
 * ending), so nothing runs while nothing happens. A press is looked at before what it pressed can go away, both as it
 * goes down and as it lets go. `isStill` looks again, for a change not yet told.
 */
export function useStillness() {
  const [element, ref] = useState<HTMLElement | null>(null);
  const [still, setStill] = useState(false);
  const known = useRef(false);
  const place = useRef<DOMRect>(undefined);
  const covered = useRef<readonly boolean[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const settle = useCallback((value: boolean) => {
    known.current = value;
    setStill(value);
  }, []);

  const waitAgain = useCallback(() => {
    settle(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => settle(true), STILL_DELAY_MS);
  }, [settle]);

  const look = useCallback(
    (at: HTMLElement) => {
      const now = at.getBoundingClientRect();
      const before = place.current;
      const moved = !before || before.x !== now.x || before.y !== now.y;
      // A button that cannot be pressed lets the pointer through, so what is under it would read as covering it.
      const over = at.matches(':disabled') ? covered.current : coveredPoints(at, now);
      const uncovered = covered.current.some((was, point) => was && !over[point]);
      place.current = now;
      covered.current = over;
      if (moved || uncovered) waitAgain();
    },
    [waitAgain],
  );

  useLayoutEffect(() => {
    if (!element) return;
    const see = () => look(element);
    // What is pressed may leave the spot with every point looked at still covered, or none ever covered.
    const press = (event: MouseEvent) => {
      if (pressedOver(element, event)) waitAgain();
    };
    // A layer goes as the press lets go, so the wait counts from then. A click the keyboard sent pressed no spot.
    const release = (event: MouseEvent) => {
      if (event.detail > 0) press(event);
    };
    let stop: (() => void) | undefined;
    const watch = () => {
      if (stop) return;
      const stopMoves = autoUpdate(element, element, see, { elementResize: false });
      const changes = new MutationObserver(see);
      changes.observe(document.body, { subtree: true, childList: true, attributes: true });
      for (const type of LAYER_EVENTS) document.addEventListener(type, see, true);
      document.addEventListener('pointerdown', press, true);
      document.addEventListener('click', release, true);
      stop = () => {
        stop = undefined;
        stopMoves();
        changes.disconnect();
        for (const type of LAYER_EVENTS) document.removeEventListener(type, see, true);
        document.removeEventListener('pointerdown', press, true);
        document.removeEventListener('click', release, true);
        clearTimeout(timer.current);
        place.current = undefined;
        covered.current = [];
        settle(false);
      };
    };
    // Out of view nothing is watched: it appears again, and waits again, when it comes back.
    const view =
      typeof IntersectionObserver === 'function'
        ? new IntersectionObserver((entries) => {
            if (entries.at(-1)?.isIntersecting) watch();
            else stop?.();
          })
        : undefined;
    if (view) view.observe(element);
    else watch();
    return () => {
      view?.disconnect();
      stop?.();
      clearTimeout(timer.current);
    };
  }, [element, look, settle, waitAgain]);

  const isStill = (at: HTMLElement) => {
    look(at);
    return known.current;
  };

  return { ref, still, isStill };
}
