import { hunksOf, linesOf, mergeLines } from './LineMerge';

describe('linesOf', () => {
  it.each([
    ['', []],
    ['one', ['one']],
    ['one\ntwo\n', ['one\n', 'two\n']],
    ['one\r\ntwo', ['one\r\n', 'two']],
  ])('splits %j into its lines with their endings', (text, expected) => {
    // Act
    const lines = linesOf(text);

    // Assert
    expect(lines).toEqual(expected);
  });
});

describe('hunksOf', () => {
  it('finds the stretches one side replaced, added and removed', () => {
    // Arrange
    const base = ['a', 'b', 'c', 'd', 'e'];
    const side = ['a', 'B', 'c', 'e', 'f'];

    // Act
    const hunks = hunksOf(base, side);

    // Assert
    expect(hunks).toEqual([
      { start: 1, end: 2, lines: ['B'] },
      { start: 3, end: 4, lines: [] },
      { start: 5, end: 5, lines: ['f'] },
    ]);
  });

  it('finds nothing between equal texts', () => {
    // Act
    const hunks = hunksOf(['a', 'b'], ['a', 'b']);

    // Assert
    expect(hunks).toEqual([]);
  });

  it('copes with empty texts on either side', () => {
    // Act
    const added = hunksOf([], ['a']);
    const removed = hunksOf(['a'], []);

    // Assert
    expect(added).toEqual([{ start: 0, end: 0, lines: ['a'] }]);
    expect(removed).toEqual([{ start: 0, end: 1, lines: [] }]);
  });

  it('gives up beyond the most edits it looks for', () => {
    // Act
    const hunks = hunksOf(['a', 'b', 'c'], ['x', 'y', 'z'], 3);

    // Assert
    expect(hunks).toBeUndefined();
  });
});

describe('mergeLines', () => {
  const base = 'one\ntwo\nthree\nfour\nfive\n';

  it('applies changes both sides made to different lines', () => {
    // Arrange
    const ours = 'ONE\ntwo\nthree\nfour\nfive\n';
    const theirs = 'one\ntwo\nthree\nfour\nFIVE\n';

    // Act
    const merged = mergeLines(base, ours, theirs);

    // Assert
    expect(merged).toBe('ONE\ntwo\nthree\nfour\nFIVE\n');
  });

  it('applies lines one side added and the other removed elsewhere', () => {
    // Arrange
    const ours = 'zero\none\ntwo\nthree\nfour\nfive\n';
    const theirs = 'one\ntwo\nfour\nfive\nsix\n';

    // Act
    const merged = mergeLines(base, ours, theirs);

    // Assert
    expect(merged).toBe('zero\none\ntwo\nfour\nfive\nsix\n');
  });

  it('conflicts when both sides changed the same line differently', () => {
    // Act
    const merged = mergeLines(base, 'one\nTWO\nthree\nfour\nfive\n', 'one\n2\nthree\nfour\nfive\n');

    // Assert
    expect(merged).toBeUndefined();
  });

  it('conflicts when the sides changed touching lines', () => {
    // Act
    const merged = mergeLines(base, 'one\nTWO\nthree\nfour\nfive\n', 'one\ntwo\nTHREE\nfour\nfive\n');

    // Assert
    expect(merged).toBeUndefined();
  });

  it('conflicts when one side’s change spans two of the other’s', () => {
    // Act
    const merged = mergeLines(base, 'one\nTWO\nthree\nFOUR\nfive\n', 'one\nx\nfive\n');

    // Assert
    expect(merged).toBeUndefined();
  });

  it('takes the very same change from both sides once', () => {
    // Arrange
    const ours = 'one\nTWO\nthree\nfour\nFIVE\n';
    const theirs = 'one\nTWO\nthree\nfour\nfive\n';

    // Act
    const merged = mergeLines(base, ours, theirs);

    // Assert
    expect(merged).toBe('one\nTWO\nthree\nfour\nFIVE\n');
  });

  it('conflicts when both sides added different lines at the same place', () => {
    // Act
    const merged = mergeLines('', 'mine\n', 'yours\n');

    // Assert
    expect(merged).toBeUndefined();
  });

  it.each([
    ['both sides made the same text', 'same', 'same', 'same'],
    ['only ours changed', 'mine', base, 'mine'],
    ['only theirs changed', base, 'yours', 'yours'],
  ])('takes the text at once when %s', (_, ours, theirs, expected) => {
    // Act
    const merged = mergeLines(base, ours, theirs);

    // Assert
    expect(merged).toBe(expected);
  });

  it('gives up when a side changed more than the office merges line by line', () => {
    // Act
    const merged = mergeLines('a\nb\nc\n', 'x\ny\nz\n', 'a\nb\nC\n', 2);

    // Assert
    expect(merged).toBeUndefined();
  });

  it('merges long texts with many changes on each side', () => {
    // Arrange
    const lines = Array.from({ length: 400 }, (_, index) => `line ${index}\n`);
    const ours = lines.map((line, index) => (index % 20 === 0 ? `ours ${index}\n` : line));
    const theirs = lines.map((line, index) => (index % 20 === 10 ? `theirs ${index}\n` : line));
    const expected = lines.map((line, index) =>
      index % 20 === 0 ? `ours ${index}\n` : index % 20 === 10 ? `theirs ${index}\n` : line,
    );

    // Act
    const merged = mergeLines(lines.join(''), ours.join(''), theirs.join(''));

    // Assert
    expect(merged).toBe(expected.join(''));
  });
});
