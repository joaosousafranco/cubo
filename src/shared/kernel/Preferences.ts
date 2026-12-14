/** What the person at the computer chose in the app, kept by the office so another browser opens the same way. */
export const PREFERENCE_KEYS = ['lastFloor', 'elevator', 'theme', 'language', 'floorLook'] as const;
export type PreferenceKey = (typeof PREFERENCE_KEYS)[number];

export type Preferences = Readonly<Partial<Record<PreferenceKey, string>>>;

/** The longest value a preference holds. */
export const MAX_PREFERENCE = 200;
