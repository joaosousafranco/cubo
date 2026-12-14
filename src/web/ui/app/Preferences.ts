import { PREFERENCE_KEYS, type PreferenceKey, type Preferences } from '#shared/kernel/Preferences';

import { keptItem, localKey } from '../../adapters/LocalStore';

/** The short name each preference is kept under; the brand's prefix (and the old one, on read) wraps it. */
export const PREFERENCE_NAMES: Readonly<Record<PreferenceKey, string>> = {
  lastFloor: 'lastFloor',
  elevator: 'rail',
  theme: 'theme',
  language: 'language',
  floorLook: 'floorLook',
};

/** The localStorage key each preference is written to. */
export const PREFERENCE_STORAGE: Readonly<Record<PreferenceKey, string>> = {
  lastFloor: localKey(PREFERENCE_NAMES.lastFloor),
  elevator: localKey(PREFERENCE_NAMES.elevator),
  theme: localKey(PREFERENCE_NAMES.theme),
  language: localKey(PREFERENCE_NAMES.language),
  floorLook: localKey(PREFERENCE_NAMES.floorLook),
};

/** Reads a kept preference, falling back to the key it used under the old brand. */
export function keptPreference(key: PreferenceKey, storage: Pick<Storage, 'getItem'> = localStorage): string | null {
  return keptItem(storage, PREFERENCE_NAMES[key]);
}

type Kept = (key: PreferenceKey, value: string) => void;

let tellOffice: Kept | undefined;

/** Who hears of each preference the person keeps: the office, so another browser opens the same way. */
export function onPreferenceKept(listener: Kept | undefined): void {
  tellOffice = listener;
}

/** Keeps a preference in this browser and tells the office. */
export function keepPreference(
  key: PreferenceKey,
  value: string,
  storage: Pick<Storage, 'setItem'> = localStorage,
): void {
  storage.setItem(PREFERENCE_STORAGE[key], value);
  tellOffice?.(key, value);
}

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Fills in what this browser has not chosen yet from what the office kept; answers the keys it filled. The theme may be
 * kept somewhere of its own, so each key says where it goes.
 */
export function seedPreferences(
  kept: Preferences | undefined,
  storageOf: (key: PreferenceKey) => PreferenceStorage = () => localStorage,
): PreferenceKey[] {
  return PREFERENCE_KEYS.filter((key) => {
    const value = kept?.[key];
    const storage = storageOf(key);
    if (value === undefined || keptItem(storage, PREFERENCE_NAMES[key]) !== null) return false;
    storage.setItem(PREFERENCE_STORAGE[key], value);
    return true;
  });
}
