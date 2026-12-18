import {
  PREFERENCE_KEYS,
  type PreferenceKey,
  type Preferences,
} from '@cubo/contract/kernel/Preferences';

import type { KeptValues } from '../../ports/KeptValues';
import type { OfficeClient } from '../../ports/OfficeClient';

/** The short name each preference is kept under in this browser. */
const PREFERENCE_NAMES: Readonly<Record<PreferenceKey, string>> = {
  lastFloor: 'lastFloor',
  elevator: 'rail',
  theme: 'theme',
  language: 'language',
  floorLook: 'floorLook',
};

/**
 * What the person chose, kept in this browser: the preferences the office keeps too, so another browser opens the same
 * way, and what only this browser remembers (the dock, the palette, when the person left).
 */
export class PreferencesService {
  constructor(
    private readonly store: KeptValues,
    private readonly client: OfficeClient,
  ) {}

  /** A preference this browser keeps; null when it has none. */
  kept(key: PreferenceKey): string | null {
    return this.store.read(PREFERENCE_NAMES[key]);
  }

  /** Keeps a preference in this browser and tells the office. */
  keep(key: PreferenceKey, value: string): void {
    this.store.write(PREFERENCE_NAMES[key], value);
    void this.client.command('preferences.set', { key, value });
  }

  /** Fills in what this browser has not chosen yet from what the office kept; answers the keys it filled. */
  seed(preferences: Preferences | undefined): PreferenceKey[] {
    return PREFERENCE_KEYS.filter((key) => {
      const value = preferences?.[key];
      if (value === undefined || this.kept(key) !== null) return false;
      this.store.write(PREFERENCE_NAMES[key], value);
      return true;
    });
  }

  /** Something only this browser remembers, by its name; null when it remembers nothing. */
  recall(name: string): string | null {
    return this.store.read(name);
  }

  remember(name: string, value: string): void {
    this.store.write(name, value);
  }
}
