import { StoredIds } from './StoredIds';

describe('StoredIds', () => {
  const ids = new StoredIds();

  describe('happy path', () => {
    it.each([['floor-1'], ['task_2'], ['ABC123']])('takes %s as a safe id', (id) => {
      // Act
      const safe = ids.isSafe(id);

      // Assert
      expect(safe).toBe(true);
    });

    it('takes a place whose floor and task are safe', () => {
      // Act
      const safe = ids.isSafePlace({ floorId: 'floor-1', taskId: 'task-1' });

      // Assert
      expect(safe).toBe(true);
    });
  });

  describe('error handling', () => {
    it.each([[''], ['..'], ['a/b'], ['a\\b'], ['a b'], ['a.json']])('refuses %j as an id', (id) => {
      // Act
      const safe = ids.isSafe(id);

      // Assert
      expect(safe).toBe(false);
    });

    it.each([[{ floorId: '..', taskId: 'task-1' }], [{ floorId: 'floor-1', taskId: 'a/b' }]])(
      'refuses the place %j',
      (place) => {
        // Act
        const safe = ids.isSafePlace(place);

        // Assert
        expect(safe).toBe(false);
      },
    );
  });
});
