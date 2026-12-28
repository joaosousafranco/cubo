/** Where an app's page is shown: its own dialog, or the Apps pane of the dock. */
export type AppPlace = 'dialog' | 'dock';

/** The heights the person dragged app pages to, in pixels, by app and place. */
export type AppHeights = Readonly<Record<string, number>>;

/** The name the heights are kept under in this browser. */
export const APP_HEIGHTS = 'appHeights';

/** The least an app's page takes: the height it had before it could be resized (24rem). */
export const MIN_APP_HEIGHT = 384;

/** The height an app's page opens at in each place until the person drags it. */
export const DEFAULT_APP_HEIGHT: Readonly<Record<AppPlace, number>> = { dialog: 384, dock: 448 };

/** How far an arrow key moves the handle. */
export const APP_HEIGHT_STEP = 32;

const placed = (appId: string, place: AppPlace) => `${place}:${appId}`;

/** The heights kept in this browser (`stored`); none when nothing, or nothing sensible, was kept. */
export function readAppHeights(stored: string | null): AppHeights {
  try {
    const kept: unknown = JSON.parse(stored ?? 'null');
    if (typeof kept !== 'object' || kept === null) return {};
    return Object.fromEntries(
      Object.entries(kept).filter((entry): entry is [string, number] => Number.isFinite(entry[1])),
    );
  } catch {
    return {};
  }
}

/** The tallest an app's page may be: the window's height, and never less than its least. */
export function maxAppHeight(windowHeight: number): number {
  return Math.max(MIN_APP_HEIGHT, Math.round(windowHeight));
}

/** A height an app's page can take in a window of this height. */
export function appHeight(height: number, windowHeight: number): number {
  return Math.round(Math.max(MIN_APP_HEIGHT, Math.min(height, maxAppHeight(windowHeight))));
}

/** The heights with one app's page in one place at a height; undefined goes back to the default. */
export function withAppHeight(
  heights: AppHeights,
  appId: string,
  place: AppPlace,
  height: number | undefined,
): AppHeights {
  const { [placed(appId, place)]: _dropped, ...rest } = heights;
  return height === undefined ? rest : { ...rest, [placed(appId, place)]: height };
}

/**
 * The least the commands under a page keep, in rem, and at most this share of the window: as AppPage's screen styles
 * them, before and after the person chooses a height.
 */
export const COMMANDS_ROOM_REM = { usual: 12, chosen: 7 };
export const COMMANDS_ROOM_WINDOW_SHARE = 0.3;

/** What the screen measures: the height a page and its commands share, and the size of a rem. */
export type AppRoom = { readonly free: number; readonly rem: number };

/** The height a page is shown at and the range its handle moves in. */
export type FittedHeight = { readonly height: number; readonly min: number; readonly max: number };

/**
 * The height a page really gets, so the handle says and announces what is on screen: the one the person chose
 * (`chosen`), else the place's usual one, within what the screen leaves beside the commands. With nothing measured, the
 * window is the limit.
 */
export function fittedHeight(
  chosen: number | undefined,
  place: AppPlace,
  windowHeight: number,
  room: AppRoom | undefined,
): FittedHeight {
  const usual = appHeight(DEFAULT_APP_HEIGHT[place], windowHeight);
  if (!room) {
    const height = chosen === undefined ? usual : appHeight(chosen, windowHeight);
    return { height, min: MIN_APP_HEIGHT, max: maxAppHeight(windowHeight) };
  }
  const beside = (rem: number) =>
    Math.max(
      0,
      Math.floor(room.free - Math.min(rem * room.rem, windowHeight * COMMANDS_ROOM_WINDOW_SHARE)),
    );
  const opens = Math.min(usual, beside(COMMANDS_ROOM_REM.usual));
  // The least is never more than the height it opens at, so asking for less never gives more.
  const min = Math.min(MIN_APP_HEIGHT, opens);
  const max = beside(COMMANDS_ROOM_REM.chosen);
  const height = chosen === undefined ? opens : heightWithin(chosen, { min, max });
  return { height, min, max };
}

/** A height asked for, in whole pixels, within the range the handle moves in. */
export function heightWithin(height: number, range: { min: number; max: number }): number {
  return Math.round(Math.max(range.min, Math.min(height, range.max)));
}

/** The height the person chose for an app's page in a place, if any. */
export function chosenAppHeight(
  heights: AppHeights,
  appId: string,
  place: AppPlace,
): number | undefined {
  return heights[placed(appId, place)];
}
