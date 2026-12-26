import { SessionStore } from './SessionStore';

describe('SessionStore', () => {
  describe('Behavior', () => {
    it('keeps a value under the brand prefix and reads it back', () => {
      // Arrange
      const items = new Map<string, string>();
      const store = new SessionStore({
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => void items.set(key, value),
        removeItem: (key) => void items.delete(key),
      });

      // Act
      store.write('session', 'kept');

      // Assert
      expect({
        read: store.read('session'),
        none: store.read('other'),
        keys: [...items.keys()],
      }).toEqual({
        read: 'kept',
        none: null,
        keys: ['cubo.session'],
      });
    });

    it('forgets a value it kept', () => {
      // Arrange
      const items = new Map<string, string>([['cubo.session', 'kept']]);
      const store = new SessionStore({
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => void items.set(key, value),
        removeItem: (key) => void items.delete(key),
      });

      // Act
      store.remove('session');

      // Assert
      expect({ read: store.read('session'), keys: [...items.keys()] }).toEqual({
        read: null,
        keys: [],
      });
    });
  });
});
