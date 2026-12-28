import { WebTokenScan } from './WebTokenScan';

/** The shape as a regular expression reads it, which is right but reads a long run again from each of its starts. */
const SHAPE = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g;
/** Few parts for long texts, where one token follows other runs, and more parts for short ones. */
const MIXES = [
  { pieces: ['eyJaaaaa', 'aaaaa', '.', '-'], length: 8 },
  { pieces: ['eyJ', 'eyJaaaaa', 'aaaaa', '.', '-', 'x', '_', ' '], length: 5 },
];

/** Every text of up to `length` pieces. */
const textsOf = (pieces: readonly string[], length: number): readonly string[] =>
  length === 0
    ? ['']
    : textsOf(pieces, length - 1).flatMap((start) => [
        start,
        ...pieces.map((piece) => start + piece),
      ]);

const scanned = (text: string) => new WebTokenScan(text).replaced(() => '*');

describe('WebTokenScan', () => {
  describe('happy path', () => {
    it('leaves a text with no token as it was', () => {
      // Act
      const result = scanned('eyJhbGci is not a token, nor is a.b.c');

      // Assert
      expect(result).toBe('eyJhbGci is not a token, nor is a.b.c');
    });

    it('marks each token once, and keeps what is around them', () => {
      // Act
      const result = scanned('a eyJaaaaa.bbbbb.ccccc.eyJaaaaa.bbbbb.ccccc z');

      // Assert
      expect(result).toBe('a *.* z');
    });

    it('marks what the shape written as a regular expression marks, in every mix of its parts', () => {
      // Arrange
      const texts = [...new Set(MIXES.flatMap(({ pieces, length }) => textsOf(pieces, length)))];

      // Act
      const different = texts.filter((text) => scanned(text) !== text.replace(SHAPE, '*'));

      // Assert
      expect(different).toEqual([]);
    });
  });

  describe('error handling, a long run that is no token', () => {
    const readOf = (text: string): number => {
      const scan = new WebTokenScan(text);
      scan.replaced(() => '*');
      return scan.charactersRead;
    };

    it.each(['-eyJ', '-eyx', '-ey', 'eyJaaaaa.', '.'])(
      'reads %j repeated a few times per character at most, however long the run',
      (piece) => {
        // Arrange
        const text = piece.repeat(Math.ceil(59_000 / piece.length));

        // Act
        const read = [readOf(text), readOf(text + text)];

        // Assert
        expect(read[0]).toBeLessThanOrEqual(3 * text.length);
        expect(read[1]).toBeLessThanOrEqual(2 * read[0]! + 8);
      },
    );
  });
});
