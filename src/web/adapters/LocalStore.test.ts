import { keptItem, localKey } from './LocalStore';

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return { getItem: (key: string) => items.get(key) ?? null };
}

describe('localKey', () => {
  it('wraps a short name in the brand prefix', () => {
    // Act
    const key = localKey('dock');

    // Assert
    expect(key).toBe('cubo.dock');
  });
});

describe('keptItem', () => {
  it('reads the value under the brand key', () => {
    // Arrange
    const storage = memoryStorage({ 'cubo.dock': 'open' });

    // Act
    const value = keptItem(storage, 'dock');

    // Assert
    expect(value).toBe('open');
  });

  it('falls back to the key the old brand used', () => {
    // Arrange
    const storage = memoryStorage({ 'xp-office.dock': 'kept' });

    // Act
    const value = keptItem(storage, 'dock');

    // Assert
    expect(value).toBe('kept');
  });

  it('prefers the brand key over the old one', () => {
    // Arrange
    const storage = memoryStorage({ 'cubo.dock': 'new', 'xp-office.dock': 'old' });

    // Act
    const value = keptItem(storage, 'dock');

    // Assert
    expect(value).toBe('new');
  });

  it('answers null when neither key is kept', () => {
    // Act
    const value = keptItem(memoryStorage(), 'dock');

    // Assert
    expect(value).toBeNull();
  });
});
