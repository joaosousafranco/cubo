import { type KeyboardEvent, type PointerEvent, useState } from 'react';

/** How near the bottom of what scrolls the pointer is when a drag pushes on, and how far it pushes each frame. */
export const DRAG_SCROLL_EDGE = 24;
export const DRAG_SCROLL_STEP = 16;

/** The nearest box around the element that scrolls up and down, if any. */
function scrollerOf(element: HTMLElement): HTMLElement | undefined {
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(box).overflowY)) return box;
  }
  return undefined;
}

/**
 * A handle on the bottom edge of a frame that sets its height: dragged with a mouse, a pen or a finger, stepped with
 * the arrow keys (Home and End go to the least and the most), and back to the usual height on a double-click. While it
 * is dragged, it covers the frame, so a page in an iframe does not take the pointer; held at the bottom of what scrolls
 * around it (the window when nothing does), it grows on and keeps itself in view, so one drag reaches the most.
 */
export function HeightHandle({
  label,
  hint,
  height,
  min,
  max,
  step,
  onDrag,
  onResize,
  onReset,
}: {
  label: string;
  hint: string;
  height: number;
  min: number;
  max: number;
  step: number;
  /** The height while it is dragged, to show it. */
  onDrag(height: number): void;
  /** The height it is set to: when a drag ends, by a key. */
  onResize(height: number): void;
  onReset(): void;
}) {
  const [dragging, setDragging] = useState(false);

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget;
    const startY = event.clientY;
    const startHeight = height;
    const scroller = scrollerOf(handle);
    let pointerY = startY;
    let pushed = 0;
    let frame: number | undefined;
    let moved = false;
    handle.setPointerCapture?.(event.pointerId);
    setDragging(true);
    const dragged = () => startHeight + pointerY - startY + pushed;
    const bottom = () => (scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight);
    const atEdge = () => pointerY >= bottom() - DRAG_SCROLL_EDGE;
    // Held at the bottom of what scrolls, the frame grows a step each frame and what scrolls keeps the handle in view.
    const pushOn = () => {
      frame = undefined;
      handle.scrollIntoView({ block: 'nearest' });
      if (!atEdge() || dragged() >= max) return;
      pushed += DRAG_SCROLL_STEP;
      onDrag(dragged());
      frame = requestAnimationFrame(pushOn);
    };
    const move = (event: globalThis.PointerEvent) => {
      pointerY = event.clientY;
      moved = true;
      onDrag(dragged());
      if (frame === undefined && atEdge()) frame = requestAnimationFrame(pushOn);
    };
    const end = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      setDragging(false);
      if (moved) onResize(dragged());
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  const keyResize = (event: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowDown: height + step, ArrowUp: height - step, Home: min, End: max }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    onResize(to);
  };

  return (
    <>
      {dragging && <div aria-hidden className="absolute inset-0 z-10 cursor-row-resize" />}
      {/* biome-ignore lint/a11y/useSemanticElements: a draggable splitter has no semantic element; hr cannot take focus or pointer drags */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={label}
        title={hint}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={height}
        tabIndex={0}
        onPointerDown={startDrag}
        onKeyDown={keyResize}
        onDoubleClick={onReset}
        className="group flex h-4 shrink-0 cursor-row-resize touch-none items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* At rest the grip stands out at least 3:1 from the page in both themes: 3.7:1 light, 5.2:1 dark. */}
        <span
          data-grip
          className="h-1 w-12 rounded-full bg-muted-foreground/80 group-hover:bg-primary group-focus-visible:bg-primary"
        />
      </div>
    </>
  );
}
