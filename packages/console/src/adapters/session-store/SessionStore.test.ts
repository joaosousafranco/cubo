import { SessionStore } from './SessionStore';

describe('SessionStore', () => {
  describe('Behavior', () => {
    it('keeps a value under the brand prefix and reads it back', () => {
      // Arrange
      const items = new Map<string, string>();
      const store = new SessionStore({
        getItem: (key) => items.get(key) ?? null,
        setItem: (key, value) => void items.set(key, value),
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
  });
});
