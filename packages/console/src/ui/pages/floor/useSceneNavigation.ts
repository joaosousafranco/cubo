import { type RefObject, useEffect, useRef } from 'react';

import { clampZoom, PAN_STEP, scrollAround, wheelFactor, ZOOM_FACTOR } from './SceneView';

/** How far a press moves before it counts as dragging the scene rather than clicking it. */
const DRAG_PX = 4;

type Zooming = {
  readonly zoom: number;
  readonly setZoom: (zoom: number) => void;
  /** The smallest the scene may be zoomed out to here. */
  readonly minZoom: number;
};

/**
 * Moving around the office scene in its scrolling view: the wheel or a pinch zooms around the pointer, dragging pans
 * (a click after a drag does nothing), and with the view in focus the arrow keys pan, + and − zoom and 0 resets.
 */
export function useSceneNavigation(
  view: RefObject<HTMLElement | null>,
  { zoom, setZoom, minZoom }: Zooming,
) {
  const current = useRef(zoom);
  current.current = zoom;
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<
    { x: number; y: number; left: number; top: number; moved: boolean } | undefined
  >(undefined);
  const pinch = useRef<number | undefined>(undefined);

  /** Zooms by `factor`, keeping the point at (`x`, `y`) in the view where it is. */
  const zoomBy = (factor: number, x?: number, y?: number) => {
    const element = view.current!;
    const next = clampZoom(current.current * factor, minZoom);
    if (next === current.current) return;
    const ratio = next / current.current;
    const rect = element.getBoundingClientRect();
    const offsetX = x === undefined ? element.clientWidth / 2 : x - rect.left;
    const offsetY = y === undefined ? element.clientHeight / 2 : y - rect.top;
    const left = scrollAround(element.scrollLeft, offsetX, ratio);
    const top = scrollAround(element.scrollTop, offsetY, ratio);
    current.current = next;
    setZoom(next);
    requestAnimationFrame(() => {
      element.scrollLeft = left;
      element.scrollTop = top;
    });
  };

  // React listens to the wheel passively, so the page would scroll too; this listener takes the wheel for itself.
  useEffect(() => {
    const element = view.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomBy(wheelFactor(event.deltaY), event.clientX, event.clientY);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  });

  const distance = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a!.x - b!.x, a!.y - b!.y);
  };

  return {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const element = view.current!;
      if (pointers.current.size > 1) {
        drag.current = undefined;
        pinch.current = distance();
        return;
      }
      drag.current = {
        x: event.clientX,
        y: event.clientY,
        left: element.scrollLeft,
        top: element.scrollTop,
        moved: false,
      };
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      if (!pointers.current.has(event.pointerId)) return;
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch.current !== undefined) {
        const now = distance();
        const [a, b] = [...pointers.current.values()];
        zoomBy(now / pinch.current, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2);
        pinch.current = now;
        return;
      }
      const dragging = drag.current;
      if (!dragging) return;
      const dx = event.clientX - dragging.x;
      const dy = event.clientY - dragging.y;
      if (!dragging.moved && Math.hypot(dx, dy) < DRAG_PX) return;
      dragging.moved = true;
      view.current!.scrollLeft = dragging.left - dx;
      view.current!.scrollTop = dragging.top - dy;
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      pointers.current.delete(event.pointerId);
      if (pointers.current.size < 2) pinch.current = undefined;
    },
    /** A click that ends a drag is the drag's, not a click on whoever is under the pointer. */
    onClickCapture: (event: React.MouseEvent<HTMLElement>) => {
      if (drag.current?.moved) {
        event.stopPropagation();
        event.preventDefault();
      }
      drag.current = undefined;
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.target !== event.currentTarget) return;
      const element = view.current!;
      const pans: Readonly<Record<string, readonly [number, number]>> = {
        ArrowLeft: [-PAN_STEP, 0],
        ArrowRight: [PAN_STEP, 0],
        ArrowUp: [0, -PAN_STEP],
        ArrowDown: [0, PAN_STEP],
      };
      const pan = pans[event.key];
      if (pan) {
        element.scrollLeft += pan[0];
        element.scrollTop += pan[1];
      } else if (event.key === '+' || event.key === '=') zoomBy(ZOOM_FACTOR);
      else if (event.key === '-') zoomBy(1 / ZOOM_FACTOR);
      else if (event.key === '0') setZoom(1);
      else return;
      event.preventDefault();
    },
    zoomBy,
  };
}
