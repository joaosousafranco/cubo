import { keepPreference, onPreferenceKept, PREFERENCE_STORAGE, seedPreferences } from './Preferences';

describe('Preferences', () => {
  afterEach(() => {
    onPreferenceKept(undefined);
    localStorage.clear();
  });

  it('keeps a preference in the browser and tells whoever listens', () => {
    // Arrange
    const told: string[] = [];
    keepPreference('theme', 'light');
    onPreferenceKept((key, value) => told.push(`${key}=${value}`));

    // Act
    keepPreference('floorLook', 'board');

    // Assert
    expect({
      stored: [localStorage.getItem(PREFERENCE_STORAGE.theme), localStorage.getItem(PREFERENCE_STORAGE.floorLook)],
      told,
    }).toEqual({ stored: ['light', 'board'], told: ['floorLook=board'] });
  });

  it('fills in only what the browser has not chosen yet', () => {
    // Arrange
    localStorage.setItem(PREFERENCE_STORAGE.theme, 'dark');

    // Act
    const filled = seedPreferences({ theme: 'light', language: 'pt-PT', lastFloor: 'floor-2' });
    const none = seedPreferences(undefined);

    // Assert
    expect({
      filled,
      none,
      theme: localStorage.getItem(PREFERENCE_STORAGE.theme),
      language: localStorage.getItem(PREFERENCE_STORAGE.language),
    }).toEqual({ filled: ['lastFloor', 'language'], none: [], theme: 'dark', language: 'pt-PT' });
  });
});
