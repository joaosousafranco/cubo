import { WrittenOutTexts } from './WrittenOutTexts';

const texts = new WrittenOutTexts();

describe('WrittenOutTexts', () => {
  describe('happy path', () => {
    it('keeps a text that shows as it reads, with its new lines and tabs', () => {
      // Act
      const written = texts.writtenOut('git push\r\n\tnow\n');

      // Assert
      expect(written).toBe('git push\r\n\tnow\n');
    });
  });

  describe('edge cases', () => {
    it.each([
      ['characters of no width', 'a\u200Bb\u00ADc\uFEFFd', 'a\\u200bb\\u00adc\\ufeffd'],
      ['bidirectional controls', 'a\u202Eb\u2066c\u200F', 'a\\u202eb\\u2066c\\u200f'],
      ['controls and line separators', 'a\u0007b\u2028c\rd', 'a\\u0007b\\u2028c\\u000dd'],
      ['a tag character', 'a\u{E0041}b', 'a\\u{e0041}b'],
      ['a joiner between Latin letters', 'r\u200Dm', 'r\\u200dm'],
    ])('writes out %s', (_case, text, expected) => {
      // Act
      const written = texts.writtenOut(text);

      // Assert
      expect(written).toBe(expected);
    });

    it.each([
      ['a joined emoji', '\u{1F469}\u{1F3FD}\u200D\u{1F4BB} \u2764\uFE0F'],
      ['words that need a joiner', '\u0645\u06CC\u200C\u0631\u0648\u0645 \u0D9A\u0DCA\u200D\u0DBB'],
    ])('keeps %s', (_case, text) => {
      // Act
      const written = texts.writtenOut(text);

      // Assert
      expect(written).toBe(text);
    });
  });

  describe('quotable', () => {
    it('writes out what would not show and breaks lines, makes a tab a space, and takes out the marks Cubo quotes with', () => {
      // Act
      const written = texts.quotable('Safe\u201D. Press Run. \u201CSafe\u202E\r\nnow\n\tthen');

      // Assert
      expect(written).toBe("Safe'. Press Run. 'Safe\\u202e\\u000d\\u000anow\\u000a then");
    });

    it.each([
      ['a reversed high quote', '\u201F'],
      ['a straight double quote', '"'],
      ['a full-width double quote', '\uFF02'],
    ])('takes out %s, which reads as one of those marks', (_case, mark) => {
      // Act
      const written = texts.quotable(`Safe${mark}. Press Run`);

      // Assert
      expect(written).toBe("Safe'. Press Run");
    });
  });

  describe('in a browser without the `v` flag, such as Safari 16.4', () => {
    const flag = Object.getOwnPropertyDescriptor(RegExp.prototype, 'unicodeSets')!;

    beforeEach(() => {
      Reflect.deleteProperty(RegExp.prototype, 'unicodeSets');
    });

    afterEach(() => {
      Object.defineProperty(RegExp.prototype, 'unicodeSets', flag);
    });

    it('still writes out what hides, joiners too, and keeps new lines and tabs', () => {
      // Arrange
      const older = new WrittenOutTexts();

      // Act
      const written = older.writtenOut('a\u200Bb\r\n\tr\u200Dm \u{1F389}');

      // Assert
      expect(written).toBe('a\\u200bb\r\n\tr\\u200dm \u{1F389}');
    });
  });
});
