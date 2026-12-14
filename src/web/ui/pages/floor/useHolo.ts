import { type RefObject, useEffect, useRef, useState } from 'react';

import { motionAllowed } from '../../app/shell/FloorDoors';
import { CENTER, type Point } from './FutureLayout';
import {
  bounce,
  fitScale,
  glide,
  HOME,
  type MapView,
  panBy,
  panelBounds,
  type Sample,
  type Size,
  toDrawing,
  velocityOf,
  zoomAround,
} from './FutureMotion';
import { PAN_STEP, wheelFactor, ZOOM_FACTOR } from './SceneView';

/** How far a press moves before it counts as a drag rather than a click. */
const DRAG_PX = 4;

/** The fastest a fling starts, in pixels a millisecond, so a wild throw stays on screen. */
const TOP_SPEED = 3;

/** How many recent pointer samples a drag keeps for its fling. */
const SAMPLES = 8;

const capped = (velocity: Point): Point => {
  const speed = Math.hypot(velocity.x, velocity.y);
  return speed > TOP_SPEED ? { x: (velocity.x / speed) * TOP_SPEED, y: (velocity.y / speed) * TOP_SPEED } : velocity;
};

/** Runs `step` every frame with the milliseconds since the last one, until it answers false or `stop` is called. */
function animate(step: (dt: number) => boolean): () => void {
  let frame = 0;
  let last = performance.now();
  const tick = (now: number) => {
    const dt = Math.min(48, now - last);
    last = now;
    frame = step(dt) ? requestAnimationFrame(tick) : 0;
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

/**
 * Moving the tactical map by hand: drag to pan and let go to fling it, the wheel or a two-finger pinch zooms around the
 * pointer, and with the map in focus the arrow keys pan, + and − zoom and 0 brings it home. A click that ends a drag
 * belongs to the drag. Nothing glides when the system asks for less motion.
 */
export function useHoloMap(box: RefObject<HTMLElement | null>) {
  const [view, setView] = useState<MapView>(HOME);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  const current = useRef(view);
  current.current = view;
  const sized = useRef(size);
  sized.current = size;
  const pointers = useRef(new Map<number, Point>());
  const drag = useRef<{ last: Point; samples: Sample[]; moved: boolean } | undefined>(undefined);
  const pinch = useRef<number | undefined>(undefined);
  const stopGlide = useRef<(() => void) | undefined>(undefined);

  const move = (next: MapView) => {
    current.current = next;
    setView(next);
  };
  const local = (clientX: number, clientY: number): Point => {
    const rect = box.current!.getBoundingClientRect();
    return toDrawing(sized.current, { x: clientX - rect.left, y: clientY - rect.top });
  };
  const zoomBy = (factor: number, at: Point = toDrawing(sized.current, center(sized.current))) =>
    move(zoomAround(current.current, factor, at));
  const halt = () => {
    stopGlide.current?.();
    stopGlide.current = undefined;
  };

  useEffect(() => {
    const element = box.current!;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [box]);

  // React listens to the wheel passively, so the page would scroll too; this listener takes the wheel for itself.
  useEffect(() => {
    const element = box.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      halt();
      zoomBy(wheelFactor(event.deltaY), local(event.clientX, event.clientY));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  });

  useEffect(() => halt, []);

  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a!.x - b!.x, a!.y - b!.y);
  };

  const handlers = {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      halt();
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.current.size > 1) {
        drag.current = undefined;
        pinch.current = spread();
        return;
      }
      const at = { x: event.clientX, y: event.clientY };
      drag.current = { last: at, samples: [{ ...at, t: event.timeStamp }], moved: false };
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      if (!pointers.current.has(event.pointerId)) return;
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch.current !== undefined) {
        const now = spread();
        const [a, b] = [...pointers.current.values()];
        zoomBy(now / pinch.current, local((a!.x + b!.x) / 2, (a!.y + b!.y) / 2));
        pinch.current = now;
        return;
      }
      const dragging = drag.current;
      if (!dragging) return;
      const first = dragging.samples[0]!;
      if (!dragging.moved && Math.hypot(event.clientX - first.x, event.clientY - first.y) < DRAG_PX) return;
      if (!dragging.moved) event.currentTarget.setPointerCapture(event.pointerId);
      dragging.moved = true;
      const scale = fitScale(sized.current);
      move(
        panBy(current.current, (event.clientX - dragging.last.x) / scale, (event.clientY - dragging.last.y) / scale),
      );
      dragging.last = { x: event.clientX, y: event.clientY };
      dragging.samples = [...dragging.samples, { x: event.clientX, y: event.clientY, t: event.timeStamp }].slice(
        -SAMPLES,
      );
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      pointers.current.delete(event.pointerId);
      if (pointers.current.size < 2) pinch.current = undefined;
      const dragging = drag.current;
      if (!dragging?.moved || !motionAllowed()) return;
      let velocity = capped(velocityOf(dragging.samples));
      const scale = fitScale(sized.current);
      stopGlide.current = animate((dt) => {
        const next = glide(velocity, dt);
        velocity = next.velocity;
        move(panBy(current.current, next.step.x / scale, next.step.y / scale));
        return next.moving;
      });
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
      const pans: Readonly<Record<string, readonly [number, number]>> = {
        ArrowLeft: [PAN_STEP, 0],
        ArrowRight: [-PAN_STEP, 0],
        ArrowUp: [0, PAN_STEP],
        ArrowDown: [0, -PAN_STEP],
      };
      const pan = pans[event.key];
      if (pan) move(panBy(current.current, pan[0], pan[1]));
      else if (event.key === '+' || event.key === '=') zoomBy(ZOOM_FACTOR);
      else if (event.key === '-') zoomBy(1 / ZOOM_FACTOR);
      else if (event.key === '0') move(HOME);
      else return;
      event.preventDefault();
    },
  };

  return { view, size, handlers, zoomBy, home: () => move(HOME), centerOn: (at: Point) => move(centered(at, view)) };
}

const center = (size: Size): Point => ({ x: size.width / 2, y: size.height / 2 });

/** The view that brings the drawing point `at` to the middle at the same zoom. */
function centered(at: Point, view: MapView): MapView {
  return panBy(view, CENTER.x - (at.x * view.k + view.x), CENTER.y - (at.y * view.k + view.y));
}

/** A step a panel moves by from the keyboard, in pixels. */
const NUDGE = 24;

/**
 * A floating panel picked up by its handle: drag it anywhere in its box and let go to fling it, bouncing off the edges;
 * the arrow keys on the handle nudge it and Enter or a double click sends it home. It only glides when motion is allowed.
 */
export function useFling(panel: RefObject<HTMLElement | null>) {
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 });
  const [held, setHeld] = useState(false);
  const current = useRef(offset);
  current.current = offset;
  const grab = useRef<{ from: Point; start: Point; samples: Sample[]; bounds: ReturnType<typeof panelBounds> }>(
    undefined,
  );
  const stopGlide = useRef<(() => void) | undefined>(undefined);

  useEffect(() => () => stopGlide.current?.(), []);

  const place = (at: Point) => {
    current.current = at;
    setOffset(at);
  };
  const boundsNow = () => {
    const element = panel.current!;
    const parent = element.parentElement!;
    return panelBounds(rectOf(element), rectOf(parent), current.current);
  };
  const keep = (at: Point) => bounce(at, { x: 0, y: 0 }, boundsNow()).at;

  return {
    offset,
    held,
    handle: {
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        event.stopPropagation();
        stopGlide.current?.();
        event.currentTarget.setPointerCapture(event.pointerId);
        const from = { x: event.clientX, y: event.clientY };
        grab.current = {
          from,
          start: current.current,
          samples: [{ ...from, t: event.timeStamp }],
          bounds: boundsNow(),
        };
        setHeld(true);
      },
      onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
        const holding = grab.current;
        if (!holding) return;
        const wanted = {
          x: holding.start.x + event.clientX - holding.from.x,
          y: holding.start.y + event.clientY - holding.from.y,
        };
        place(bounce(wanted, { x: 0, y: 0 }, holding.bounds).at);
        holding.samples = [...holding.samples, { x: event.clientX, y: event.clientY, t: event.timeStamp }].slice(
          -SAMPLES,
        );
      },
      onPointerUp: () => {
        const holding = grab.current;
        grab.current = undefined;
        setHeld(false);
        if (!holding || !motionAllowed()) return;
        let velocity = capped(velocityOf(holding.samples));
        stopGlide.current = animate((dt) => {
          const next = glide(velocity, dt);
          const kept = bounce(
            { x: current.current.x + next.step.x, y: current.current.y + next.step.y },
            next.velocity,
            holding.bounds,
          );
          velocity = kept.velocity;
          place(kept.at);
          return next.moving;
        });
      },
      onDoubleClick: () => place({ x: 0, y: 0 }),
      onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
        const nudges: Readonly<Record<string, readonly [number, number]>> = {
          ArrowLeft: [-NUDGE, 0],
          ArrowRight: [NUDGE, 0],
          ArrowUp: [0, -NUDGE],
          ArrowDown: [0, NUDGE],
        };
        const nudge = nudges[event.key];
        if (nudge) place(keep({ x: current.current.x + nudge[0], y: current.current.y + nudge[1] }));
        else if (event.key === 'Enter') place({ x: 0, y: 0 });
        else return;
        event.preventDefault();
      },
    },
  };
}

function rectOf(element: Element) {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left, y: top, width, height };
}
