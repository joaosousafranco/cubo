import { WALL_HEIGHT } from './OfficeLayout';

/** Where an app's screen hangs on the back wall, in pixels along it. */
export type WallScreenBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
};

/**
 * Where the wall's app screens, clock and board hang on the right-hand back wall, and the window-free span they reserve
 * on it.
 */
export type WallGeom = {
  readonly screens: readonly WallScreenBox[];
  readonly clockCx: number;
  readonly clockCy: number;
  readonly boardX: number;
  readonly boardY: number;
  readonly boardW: number;
  readonly reserve: readonly [number, number];
};

export const CLOCK_R = 22;
/** Where the first thing on the wall hangs, from the corner. */
const START = 14;
const GAP = 10;
const SCREEN_W = 96;
const SCREEN_MIN_W = 56;
const SCREEN_H = 64;
const BOARD_MIN_W = 120;
const BOARD_MAX_W = 210;
/** The clock, the gap after it, the narrowest board and the space before the first window. */
const FIXTURES = CLOCK_R * 2 + 20 + BOARD_MIN_W + 14;

/** The screens, then the clock, then the board, from the corner along the wall; screens narrow on a short wall. */
export function wallGeom(wallLength: number, count: number): WallGeom {
  const room = count === 0 ? 0 : Math.floor((wallLength - START - FIXTURES) / count) - GAP;
  const width = Math.max(SCREEN_MIN_W, Math.min(SCREEN_W, room));
  const screens = Array.from({ length: count }, (_, index) => ({
    x: START + index * (width + GAP),
    y: -WALL_HEIGHT + 8,
    width,
    height: SCREEN_H,
  }));
  const clockCx = START + count * (width + GAP) + CLOCK_R;
  const clockCy = -WALL_HEIGHT + 30;
  const boardX = clockCx + CLOCK_R + 20;
  const boardW = Math.max(BOARD_MIN_W, Math.min(BOARD_MAX_W, wallLength - boardX - 14));
  const boardY = -WALL_HEIGHT + 4;
  return {
    screens,
    clockCx,
    clockCy,
    boardX,
    boardY,
    boardW,
    reserve: [START - 8, boardX + boardW + 10],
  };
}
