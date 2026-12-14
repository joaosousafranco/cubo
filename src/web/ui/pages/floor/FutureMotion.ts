import { CENTER, type Point, VIEW } from './FutureLayout';

/** Where the tactical map is moved to and how far it is zoomed, in drawing units. */
export type MapView = { readonly x: number; readonly y: number; readonly k: number };

export type Size = { readonly width: number; readonly height: number };

/** A rectangle, on screen or in the drawing. */
export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };

/** The limits a fling keeps a panel within, as offsets from where it started. */
export type Bounds = { readonly minX: number; readonly maxX: number; readonly minY: number; readonly maxY: number };

/** A pointer's place at a moment, for working out how fast it was moving when let go. */
export type Sample = { readonly x: number; readonly y: number; readonly t: number };

/** How far the map is zoomed at first: out enough that the base clears the strip along the top and the console. */
export const HOME_K = 0.74;

/** How far above the drawing's middle the base opens, since the console along the bottom is taller than the top strip. */
export const HOME_LIFT = 56;

/** The view the map opens on: the base a little above the middle, zoomed out. */
export const HOME: MapView = { x: CENTER.x * (1 - HOME_K), y: CENTER.y * (1 - HOME_K) - HOME_LIFT, k: HOME_K };
export const MIN_K = 0.5;
export const MAX_K = 3;

/** How much of its speed a flung thing keeps each frame (a sixtieth of a second). */
export const FRICTION = 0.93;

/** Below this speed, in pixels a millisecond, a flung thing stops. */
export const REST = 0.02;

/** How much of its speed a panel keeps when it bounces off an edge. */
export const BOUNCE = 0.45;

/** How far back the last samples reach when working out a fling's speed, in milliseconds. */
const RECENT_MS = 100;

/** How many screen pixels one drawing unit takes when the map fits its box; one when the box is not laid out. */
export function fitScale(size: Size): number {
  const scale = Math.min(size.width / VIEW.width, size.height / VIEW.height);
  return scale > 0 ? scale : 1;
}

/** The drawing point under a point on screen, measured from the box's top left corner. */
export function toDrawing(size: Size, at: Point): Point {
  const scale = fitScale(size);
  return {
    x: (at.x - (size.width - VIEW.width * scale) / 2) / scale,
    y: (at.y - (size.height - VIEW.height * scale) / 2) / scale,
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** A view whose middle stays within the deck's own reach of the drawing's middle. */
export function clampView(view: MapView): MapView {
  const limitX = CENTER.x * view.k;
  const limitY = CENTER.y * view.k;
  const offsetX = clamp(view.x + CENTER.x * view.k - CENTER.x, -limitX, limitX);
  const offsetY = clamp(view.y + CENTER.y * view.k - CENTER.y, -limitY, limitY);
  return { x: offsetX - CENTER.x * view.k + CENTER.x, y: offsetY - CENTER.y * view.k + CENTER.y, k: view.k };
}

/** The view zoomed by `factor`, keeping the drawing point `at` where it is. */
export function zoomAround(view: MapView, factor: number, at: Point): MapView {
  const k = clamp(Math.round(view.k * factor * 100) / 100, MIN_K, MAX_K);
  const ratio = k / view.k;
  return clampView({ x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio, k });
}

/** The view moved by (`dx`, `dy`) drawing units. */
export function panBy(view: MapView, dx: number, dy: number): MapView {
  return clampView({ x: view.x + dx, y: view.y + dy, k: view.k });
}

/** The part of the drawing a box of `size` shows under `view`. */
export function visibleBox(view: MapView, size: Size): Box {
  const scale = fitScale(size);
  const width = size.width > 0 ? size.width / scale : VIEW.width;
  const height = size.height > 0 ? size.height / scale : VIEW.height;
  const left = (VIEW.width - width) / 2;
  const top = (VIEW.height - height) / 2;
  return { x: (left - view.x) / view.k, y: (top - view.y) / view.k, width: width / view.k, height: height / view.k };
}

/** How fast a pointer was moving when let go, in pixels a millisecond, from its last samples. */
export function velocityOf(samples: readonly Sample[]): Point {
  const last = samples.at(-1);
  if (!last) return { x: 0, y: 0 };
  const first = samples.find((sample) => last.t - sample.t <= RECENT_MS)!;
  const span = last.t - first.t;
  return span > 0 ? { x: (last.x - first.x) / span, y: (last.y - first.y) / span } : { x: 0, y: 0 };
}

/** One step of a glide after a fling: how far it moves in `dt` milliseconds, its speed after, and whether it goes on. */
export function glide(velocity: Point, dt: number): { step: Point; velocity: Point; moving: boolean } {
  const keep = FRICTION ** (dt / 16);
  const next = { x: velocity.x * keep, y: velocity.y * keep };
  return { step: { x: next.x * dt, y: next.y * dt }, velocity: next, moving: Math.hypot(next.x, next.y) > REST };
}

/** A panel's offset kept within `bounds`; hitting an edge sends it back the other way, slower. */
export function bounce(at: Point, velocity: Point, bounds: Bounds): { at: Point; velocity: Point } {
  const axis = (value: number, speed: number, min: number, max: number) =>
    value < min
      ? { value: min, speed: Math.abs(speed) * BOUNCE }
      : value > max
        ? { value: max, speed: -Math.abs(speed) * BOUNCE }
        : { value, speed };
  const x = axis(at.x, velocity.x, bounds.minX, bounds.maxX);
  const y = axis(at.y, velocity.y, bounds.minY, bounds.maxY);
  return { at: { x: x.value, y: y.value }, velocity: { x: x.speed, y: y.speed } };
}

/** How far a panel at `offset` may move and still be wholly inside its box; anywhere when the box is not laid out. */
export function panelBounds(panel: Box, box: Box, offset: Point): Bounds {
  if (box.width <= 0 || box.height <= 0) {
    return { minX: -Infinity, maxX: Infinity, minY: -Infinity, maxY: Infinity };
  }
  return {
    minX: offset.x + box.x - panel.x,
    maxX: offset.x + box.x + box.width - (panel.x + panel.width),
    minY: offset.y + box.y - panel.y,
    maxY: offset.y + box.y + box.height - (panel.y + panel.height),
  };
}
