/** The smallest and largest the office scene draws, and where it starts. */
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 4;

/** Below 640 px the scene is already at its smallest readable size at 100%: zooming out stops at 80%. */
export const NARROW_MIN_ZOOM = 0.8;

/** How much one press of zoom in or out (a button, + or −) changes the size. */
export const ZOOM_FACTOR = 1.25;

/** How far an arrow key moves the scene, in pixels. */
export const PAN_STEP = 48;

/** A zoom kept within the scene's limits (`min`, the smallest, by default the scene's own), rounded to whole percents. */
export function clampZoom(zoom: number, min: number = MIN_ZOOM): number {
  return Math.min(MAX_ZOOM, Math.max(min, Math.round(zoom * 100) / 100));
}

/** How much a wheel turn zooms: a notch (about 100 pixels) is a little over a tenth, up or down. */
export function wheelFactor(deltaY: number): number {
  return Math.exp(-deltaY / 800);
}

/**
 * Where the view scrolls to so that the point under the pointer stays under it as the zoom changes: `offset` is the
 * pointer's place in the view, `scroll` how far the view had scrolled.
 */
export function scrollAround(scroll: number, offset: number, ratio: number): number {
  return Math.max(0, (scroll + offset) * ratio - offset);
}
