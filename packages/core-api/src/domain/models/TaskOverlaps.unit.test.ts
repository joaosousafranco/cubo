import type { TaskCard } from './TaskCard';
import { TaskOverlaps } from './TaskOverlaps';

const overlaps = new TaskOverlaps();

function card(
  taskId: string,
  files: readonly string[],
  parentTaskId?: string,
  requirements: readonly string[] = [],
): TaskCard {
  return {
    taskId,
    title: taskId,
    status: 'working',
    ...(parentTaskId ? { parentTaskId } : {}),
    rootTaskId: parentTaskId ?? taskId,
    runMode: 'manual',
    type: 'Software engineer',
    goal: 'Goal',
    direction: [],
    files,
    requirements,
  };
}

describe('TaskOverlaps', () => {
  describe('between', () => {
    describe('happy path', () => {
      it('reports two trees that share a file, once', () => {
        // Arrange
        const cards = [card('b', ['src/a.ts', 'src/b.ts']), card('a', ['src/a.ts'])];

        // Act
        const found = overlaps.between(cards);

        // Assert
        expect(found).toEqual([
          { key: 'a|b', a: cards[1], b: cards[0], files: ['src/a.ts'], requirements: [] },
        ]);
      });

      it('reports two trees that share only their 25th file', () => {
        // Arrange
        const many = (prefix: string) =>
          Array.from({ length: 24 }, (_, i) => `${prefix}/${i}.ts`).concat('shared.ts');
        const cards = [card('a', many('a')), card('b', many('b'))];

        // Act
        const found = overlaps.between(cards);

        // Assert
        expect(found.map(({ key, files }) => ({ key, files }))).toEqual([
          { key: 'a|b', files: ['shared.ts'] },
        ]);
      });

      it('reports one overlap per pair of trees, on the root cards, with the union of shared files', () => {
        // Arrange
        const cards = [
          card('a-2', ['x.ts'], 'a'),
          card('b-9', ['x.ts', 'y.ts'], 'b'),
          card('a', ['y.ts']),
          card('b', []),
        ];

        // Act
        const found = overlaps.between(cards);

        // Assert
        expect(
          found.map(({ key, a, b, files }) => ({ key, a: a.taskId, b: b.taskId, files })),
        ).toEqual([{ key: 'a|b', a: 'a', b: 'b', files: ['x.ts', 'y.ts'] }]);
      });

      it('reports two trees that share a requirement and no file, with the shared requirements', () => {
        // Arrange
        const cards = [
          card('a', ['x.ts'], undefined, ['req-2', 'req-1', 'req-3']),
          card('b', ['y.ts'], undefined, ['req-1', 'req-2']),
          card('b-1', ['z.ts'], 'b'),
        ];

        // Act
        const found = overlaps.between(cards);

        // Assert
        expect(
          found.map(({ key, a, b, files, requirements }) => ({
            key,
            a: a.taskId,
            b: b.taskId,
            files,
            requirements,
          })),
        ).toEqual([{ key: 'a|b', a: 'a', b: 'b', files: [], requirements: ['req-1', 'req-2'] }]);
      });

      it('uses the lowest task id of a tree whose root card is not on the board', () => {
        // Arrange
        const cards = [card('a-3', ['x.ts'], 'a'), card('a-2', ['x.ts'], 'a'), card('b', ['x.ts'])];

        // Act
        const found = overlaps.between(cards);

        // Assert
        expect(found.map(({ key, a, b }) => [key, a.taskId, b.taskId])).toEqual([
          ['a|b', 'a-2', 'b'],
        ]);
      });
    });

    describe('error handling', () => {
      it('never reports a task and its own sub-task, or trees sharing nothing', () => {
        // Arrange
        const cards = [
          card('a', ['x.ts'], undefined, ['req-1']),
          card('a-1', ['x.ts'], 'a', ['req-1']),
          card('c', ['z.ts'], undefined, ['req-2']),
          card('d', []),
        ];

        // Act
        const found = overlaps.between(cards);

        // Assert
        expect(found).toEqual([]);
      });
    });
  });
});
