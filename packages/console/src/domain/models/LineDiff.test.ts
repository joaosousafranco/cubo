import { LineDiff } from './LineDiff';

describe('LineDiff', () => {
  const lineDiff = new LineDiff();

  describe('lineDiff', () => {
    it('shows a new file as added lines', () => {
      // Act
      const lines = lineDiff.lineDiff(undefined, 'a\nb');

      // Assert
      expect(lines).toEqual([
        { kind: 'added', text: 'a' },
        { kind: 'added', text: 'b' },
      ]);
    });

    it('keeps unchanged lines and marks the changed ones', () => {
      // Act
      const lines = lineDiff.lineDiff('a\nb\nc\nd', 'a\nB\nc\nd\ne');

      // Assert
      expect(lines).toEqual([
        { kind: 'same', text: 'a' },
        { kind: 'removed', text: 'b' },
        { kind: 'added', text: 'B' },
        { kind: 'same', text: 'c' },
        { kind: 'same', text: 'd' },
        { kind: 'added', text: 'e' },
      ]);
    });

    it('shows emptied files as removed lines', () => {
      // Act
      const lines = lineDiff.lineDiff('a\nb', '');

      // Assert
      expect(lines).toEqual([
        { kind: 'removed', text: 'a' },
        { kind: 'removed', text: 'b' },
      ]);
    });

    it('shows very large changes whole instead of comparing them', () => {
      // Arrange
      const big = Array.from({ length: 600 }, (_, index) => `line ${index}`).join('\n');

      // Act
      const lines = lineDiff.lineDiff(big, `${big}\nmore`);

      // Assert
      expect({ count: lines.length, first: lines[0], last: lines.at(-1) }).toEqual({
        count: 1201,
        first: { kind: 'removed', text: 'line 0' },
        last: { kind: 'added', text: 'more' },
      });
    });
  });
});
