import { DiffHunks, MAX_DIFF_CELLS } from './DiffHunks';
import { LineDiff } from './LineDiff';

const diffHunks = new DiffHunks(new LineDiff());

const numbered = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `line ${from + i}`);

describe('DiffHunks', () => {
  describe('diffHunks', () => {
    it('keeps three lines of context around each change and splits changes far apart into hunks', () => {
      // Arrange
      const before = `${numbered(1, 30).join('\n')}\n`;
      const after = `${numbered(1, 30)
        .map((line) =>
          line === 'line 5' ? 'line five' : line === 'line 25' ? 'line twenty-five' : line,
        )
        .join('\n')}\n`;

      // Act
      const hunks = diffHunks.diffHunks(before, after)!;

      // Assert
      expect({
        count: hunks.length,
        first: hunks[0]?.lines.map((line) => `${line.kind[0]} ${line.text}`),
        secondStart: [hunks[1]?.beforeStart, hunks[1]?.afterStart],
        added: hunks[1]?.lines.find((line) => line.kind === 'added'),
      }).toEqual({
        count: 2,
        first: [
          's line 2',
          's line 3',
          's line 4',
          'r line 5',
          'a line five',
          's line 6',
          's line 7',
          's line 8',
        ],
        secondStart: [22, 22],
        added: { kind: 'added', text: 'line twenty-five', after: 25 },
      });
    });

    it('shows a new file as all added and a deleted one as all removed, starting at 0 on the empty side', () => {
      // Act
      const created = diffHunks.diffHunks('', 'a\nb\n')![0]!;
      const deleted = diffHunks.diffHunks('a\nb', '')![0]!;

      // Assert
      expect({
        created: [created.beforeStart, created.afterStart, created.lines.map((line) => line.kind)],
        deleted: [deleted.beforeStart, deleted.afterStart, deleted.lines.map((line) => line.kind)],
      }).toEqual({ created: [0, 1, ['added', 'added']], deleted: [1, 0, ['removed', 'removed']] });
    });

    it('keeps an empty line that changed', () => {
      // Act
      const hunks = diffHunks.diffHunks('a\n\nc\n', 'a\nb\nc\n')!;

      // Assert
      expect(hunks[0]?.lines.map((line) => `${line.kind[0]} ${line.text}`)).toEqual([
        's a',
        'r ',
        'a b',
        's c',
      ]);
    });

    it('finds no hunk in the same text, whatever its line ends', () => {
      // Act
      const hunks = diffHunks.diffHunks('a\r\nb\r\n', 'a\nb\n');

      // Assert
      expect(hunks).toEqual([]);
    });

    it('gives up on a change too large to compare, but not on a small edit to a large file', () => {
      // Arrange
      const side = Math.ceil(Math.sqrt(MAX_DIFF_CELLS)) + 1;
      const big = numbered(1, 50_000);

      // Act
      const tooLarge = diffHunks.diffHunks(
        numbered(1, side).join('\n'),
        numbered(1, side)
          .map((line) => `${line}!`)
          .join('\n'),
      );
      const small = diffHunks.diffHunks(
        big.join('\n'),
        big.map((line) => (line === 'line 25000' ? 'changed' : line)).join('\n'),
      );

      // Assert
      expect({ tooLarge, small: small?.length }).toEqual({ tooLarge: undefined, small: 1 });
    });
  });
});
