import { aNotice, aPerson, aSnapshot, aTask } from '../../../test/fixtures';
import { SnapshotSharing } from './SnapshotSharing';

describe('SnapshotSharing', () => {
  const sharing = new SnapshotSharing();

  describe('same', () => {
    it.each([
      ['equal numbers', 1, 1, true],
      ['different numbers', 1, 2, false],
      ['equal arrays', [1, { a: 'x' }], [1, { a: 'x' }], true],
      ['arrays of other lengths', [1], [1, 2], false],
      ['arrays with another item', [1, 2], [1, 3], false],
      ['equal objects', { a: 1, b: { c: [2] } }, { b: { c: [2] }, a: 1 }, true],
      ['objects with another value', { a: 1 }, { a: 2 }, false],
      ['objects with other keys', { a: 1 }, { b: 1 }, false],
      ['objects with more keys', { a: 1 }, { a: 1, b: 2 }, false],
      ['an object and an array', {}, [], false],
      ['an object and null', { a: 1 }, null, false],
      ['a value left out and one undefined', { a: 1 }, { a: 1, b: undefined }, false],
    ])('compares %s', (_, a, b, expected) => {
      // Act
      const result = sharing.same(a, b);

      // Assert
      expect(result).toBe(expected);
    });
  });

  describe('keepSnapshot', () => {
    it('takes the next snapshot when there was none', () => {
      // Arrange
      const next = aSnapshot();

      // Act
      const kept = sharing.keepSnapshot(undefined, next);

      // Assert
      expect(kept).toBe(next);
    });

    it('keeps the previous snapshot when nothing changed', () => {
      // Arrange
      const previous = aSnapshot({ tasks: [aTask()], workshops: [] });

      // Act
      const kept = sharing.keepSnapshot(previous, structuredClone(previous));

      // Assert
      expect(kept).toBe(previous);
    });

    it('keeps every unchanged slice and entity when one task changes', () => {
      // Arrange
      const previous = aSnapshot({
        staff: [aPerson(), aPerson({ id: 'staff-2' })],
        tasks: [aTask(), aTask({ id: 'task-2', staffId: 'staff-2' })],
      });
      const next = structuredClone({
        ...previous,
        tasks: [previous.tasks[0]!, { ...previous.tasks[1]!, title: 'Renamed' }],
      });

      // Act
      const kept = sharing.keepSnapshot(previous, next);

      // Assert
      expect(kept).not.toBe(previous);
      expect(kept).toEqual(next);
      expect(kept.staff).toBe(previous.staff);
      expect(kept.settings).toBe(previous.settings);
      expect(kept.floors).toBe(previous.floors);
      expect(kept.tasks).not.toBe(previous.tasks);
      expect(kept.tasks[0]).toBe(previous.tasks[0]);
      expect(kept.tasks[1]).toBe(next.tasks[1]);
    });

    it('matches entities by id when a new one comes first', () => {
      // Arrange
      const previous = aSnapshot({ notices: [aNotice(undefined, { id: 'n-1' })] });
      const next = structuredClone({
        ...previous,
        notices: [aNotice(undefined, { id: 'n-2' }), ...previous.notices],
      });

      // Act
      const kept = sharing.keepSnapshot(previous, next);

      // Assert
      expect(kept.notices[1]).toBe(previous.notices[0]);
      expect(kept.notices[0]).toBe(next.notices[0]);
    });

    it('builds a new list when an entity is removed, keeping the others', () => {
      // Arrange
      const previous = aSnapshot({ tasks: [aTask(), aTask({ id: 'task-2' })] });
      const next = structuredClone({ ...previous, tasks: [previous.tasks[0]!] });

      // Act
      const kept = sharing.keepSnapshot(previous, next);

      // Assert
      expect(kept.tasks).toEqual([previous.tasks[0]]);
      expect(kept.tasks[0]).toBe(previous.tasks[0]);
    });

    it('keeps the workshops when they are left out on both sides', () => {
      // Arrange
      const previous = aSnapshot();
      const next = structuredClone({ ...previous, tasks: [aTask()] });

      // Act
      const kept = sharing.keepSnapshot(previous, next);

      // Assert
      expect(kept.workshops).toBeUndefined();
    });

    it('carries every field of the next snapshot, the optional ones and any it does not name', () => {
      // Arrange
      const previous = aSnapshot();
      const next = Object.assign(structuredClone(previous), {
        workshops: [],
        tasks: [aTask()],
        tomorrow: [{ id: 'later-1' }],
        motto: 'Ship it',
      });

      // Act
      const kept = sharing.keepSnapshot(previous, next);

      // Assert
      expect(Object.keys(kept).sort()).toEqual(Object.keys(next).sort());
      expect(kept).toEqual(next);
    });

    it('keeps every unchanged field by reference, whatever its name', () => {
      // Arrange
      const previous = Object.assign(aSnapshot({ workshops: [] }), {
        tomorrow: [{ id: 'later-1' }],
        motto: { text: 'Ship it' },
      });
      const next = structuredClone({ ...previous, tasks: [aTask()] });

      // Act
      const kept = sharing.keepSnapshot(previous, next);

      // Assert
      const before = new Map(Object.entries(previous));
      const shared = Object.entries(kept).filter(([key, value]) => before.get(key) === value);
      expect(shared.map(([key]) => key).sort()).toEqual(
        Object.keys(previous)
          .filter((key) => key !== 'tasks')
          .sort(),
      );
    });

    it('leaves the workshops out when the next snapshot has none', () => {
      // Arrange
      const previous = aSnapshot({ workshops: [] });
      const { workshops: _gone, ...next } = structuredClone(previous);

      // Act
      const kept = sharing.keepSnapshot(previous, next);

      // Assert
      expect('workshops' in kept).toBe(false);
    });
  });

  describe('keepList', () => {
    it('keeps the previous list when every item is the same', () => {
      // Arrange
      const previous = [aTask()];

      // Act
      const kept = sharing.keepList(previous, structuredClone(previous));

      // Assert
      expect(kept).toBe(previous);
    });

    it('matches items without an id by their place', () => {
      // Arrange
      const previous = [{ at: 'a' }, { at: 'b' }];
      const next = [{ at: 'a' }, { at: 'c' }];

      // Act
      const kept = sharing.keepList(previous, next);

      // Assert
      expect(kept[0]).toBe(previous[0]);
      expect(kept[1]).toBe(next[1]);
    });

    it('takes the next list when there was none', () => {
      // Arrange
      const next = [aTask()];

      // Act
      const kept = sharing.keepList(undefined, next);

      // Assert
      expect(kept).toBe(next);
    });
  });
});
