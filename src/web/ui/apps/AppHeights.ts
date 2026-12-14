import { keptItem, localKey } from '../../adapters/LocalStore';

/** Where an app's page is shown: its own dialog, or the Apps pane of the dock. */
export type AppPlace = 'dialog' | 'dock';

/** The heights the person dragged app pages to, in pixels, by app and place. */
export type AppHeights = Readonly<Record<string, number>>;

export const APP_HEIGHTS_KEY = localKey('appHeights');

/** The least an app's page takes: the height it had before it could be resized (24rem). */
export const MIN_APP_HEIGHT = 384;

/** The height an app's page opens at in each place until the person drags it. */
export const DEFAULT_APP_HEIGHT: Readonly<Record<AppPlace, number>> = { dialog: 384, dock: 448 };

/** How far an arrow key moves the handle. */
export const APP_HEIGHT_STEP = 32;

const placed = (appId: string, place: AppPlace) => `${place}:${appId}`;

/** The heights kept in this browser; none when nothing, or nothing sensible, was kept. */
export function readAppHeights(storage: Pick<Storage, 'getItem'>): AppHeights {
  try {
    const kept: unknown = JSON.parse(keptItem(storage, 'appHeights') ?? 'null');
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

/** The height an app's page opens at in a place: the one kept for it there, else the place's default. */
export function keptAppHeight(heights: AppHeights, appId: string, place: AppPlace, windowHeight: number): number {
  return appHeight(heights[placed(appId, place)] ?? DEFAULT_APP_HEIGHT[place], windowHeight);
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

export function writeAppHeights(storage: Pick<Storage, 'setItem'>, heights: AppHeights): void {
  storage.setItem(APP_HEIGHTS_KEY, JSON.stringify(heights));
}
