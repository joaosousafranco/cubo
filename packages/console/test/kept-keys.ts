import { LocalStore } from '../src/adapters/local-store/LocalStore';

/** The localStorage key a value the console keeps lives under, by its short name, for tests that set or read it. */
export const keptKey = (name: string): string => new LocalStore(localStorage).key(name);

export const APP_HEIGHTS_KEY = keptKey('appHeights');
export const CHAT_SUGGESTION_KEY = keptKey('chatSuggestionEnded');
export const DOCK_KEY = keptKey('dock');
export const FLOOR_LOOK_KEY = keptKey('floorLook');
export const LANGUAGE_KEY = keptKey('language');
export const LAST_FLOOR_KEY = keptKey('lastFloor');
export const LEFT_AT_KEY = keptKey('leftAt');
export const PALETTE_KEY = keptKey('palette');
export const RAIL_KEY = keptKey('rail');
export const THEME_KEY = keptKey('theme');
export const WALL_KEY = keptKey('floorWall');
