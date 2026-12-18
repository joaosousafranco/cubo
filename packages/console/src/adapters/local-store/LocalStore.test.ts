import { LocalStore } from './LocalStore';

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe('LocalStore', () => {
  describe('Behavior', () => {
    it('wraps a short name in the brand prefix', () => {
      // Arrange
      const store = new LocalStore(memoryStorage());

      // Act
      const key = store.key('dock');

      // Assert
      expect(key).toBe('cubo.dock');
    });

    it('reads the value under the brand key', () => {
      // Arrange
      const store = new LocalStore(memoryStorage({ 'cubo.dock': 'open' }));

      // Act
      const value = store.read('dock');

      // Assert
      expect(value).toBe('open');
    });

    it('falls back to the key the old brand used', () => {
      // Arrange
      const store = new LocalStore(memoryStorage({ 'xp-office.dock': 'kept' }));

      // Act
      const value = store.read('dock');

      // Assert
      expect(value).toBe('kept');
    });

    it('prefers the brand key over the old one', () => {
      // Arrange
      const store = new LocalStore(memoryStorage({ 'cubo.dock': 'new', 'xp-office.dock': 'old' }));

      // Act
      const value = store.read('dock');

      // Assert
      expect(value).toBe('new');
    });

    it('answers null when neither key is kept', () => {
      // Arrange
      const store = new LocalStore(memoryStorage());

      // Act
      const value = store.read('dock');

      // Assert
      expect(value).toBeNull();
    });

    it('writes under the brand key', () => {
      // Arrange
      const storage = memoryStorage({ 'xp-office.dock': 'old' });
      const store = new LocalStore(storage);

      // Act
      store.write('dock', 'open');

      // Assert
      expect(Object.fromEntries(storage.items)).toEqual({
        'cubo.dock': 'open',
        'xp-office.dock': 'old',
      });
    });
  });
});
