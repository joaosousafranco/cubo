import { MISLEADING_IN_NAMES, PlainTexts } from './PlainTexts';

const texts = new PlainTexts();

describe('MISLEADING_IN_NAMES', () => {
  it.each([
    ['a control character', 'a\u0007b'],
    ['a line feed', 'a\nb'],
    ['a carriage return', 'a\rb'],
    ['a line separator', 'a\u2028b'],
    ['a direction override', 'a\u202Eb'],
    ['a direction isolate', 'a\u2066b'],
    ['a direction mark', 'a\u200Fb'],
  ])('finds %s', (_case, name) => {
    // Act
    const found = MISLEADING_IN_NAMES.test(name);

    // Assert
    expect(found).toBe(true);
  });

  it.each([
    ['a joined emoji', 'Ship \u{1F469}\u200D\u{1F4BB}'],
    ['Arabic', '\u0627\u0646\u0634\u0631 \u0627\u0644\u0645\u0644\u0627\u062D\u0638\u0627\u062A'],
    ['Hebrew', '\u05E4\u05E8\u05E1\u05DD \u05D4\u05E2\u05E8\u05D5\u05EA'],
    ['a tab', 'make\tnotes'],
    ['curly quotes', 'the \u201Cnew\u201D one'],
  ])('lets %s be', (_case, name) => {
    // Act
    const found = MISLEADING_IN_NAMES.test(name);

    // Assert
    expect(found).toBe(false);
  });
});

describe('PlainTexts', () => {
  describe('happy path', () => {
    it('keeps a plain text as it is, markdown signs and line breaks included', () => {
      // Act
      const clean = texts.clean('Reads the **orders**\nand [counts](https://x) them.');

      // Assert
      expect(clean).toBe('Reads the **orders**\nand [counts](https://x) them.');
    });
  });

  describe('edge cases', () => {
    it('takes out the bidirectional controls, the zero-width characters and other controls', () => {
      // Act
      const clean = texts.clean('‮ok​‍⁦ x\u0007﻿');

      // Assert
      expect(clean).toBe('ok x');
    });

    it('takes out the delete and C1 control characters, and keeps a character just past them', () => {
      // Act
      const clean = texts.clean('a\u007fb\u0085c\u009fd\u00a0e');

      // Assert
      expect(clean).toBe('abcd\u00a0e');
    });

    it('takes out the invisible characters that carry hidden text, soft hyphens and line separators', () => {
      // Act
      const clean = texts.clean('a\u00adb\u{e0041}c\u180ed\u2028e\u2029f\u115fg\ufff9h');

      // Assert
      expect(clean).toBe('abcdefgh');
    });

    it('keeps one blank line where a text has a run of them, however they hide it', () => {
      // Act
      const clean = texts.clean('a\n\nb\n\n\n\nc\n \n\u200b\n\u00a0\nd\r\n\r\n\r\ne');

      // Assert
      expect(clean).toBe('a\n\nb\n\nc\n\nd\n\ne');
    });

    it('leaves ordinary emoji readable: a joined one shows as its parts, and a heart as its plain sign', () => {
      // Act
      const clean = texts.clean(
        'Done \u{1f389} \u{1f44d}\u{1f3fd} \u{1f1f5}\u{1f1f9} \u{1f468}\u200d\u{1f4bb} \u2764\ufe0f',
      );

      // Assert
      expect(clean).toBe(
        'Done \u{1f389} \u{1f44d}\u{1f3fd} \u{1f1f5}\u{1f1f9} \u{1f468}\u{1f4bb} \u2764',
      );
    });

    it('trims the ends', () => {
      // Act
      const clean = texts.clean('  jq \n');

      // Assert
      expect(clean).toBe('jq');
    });

    it('keeps a tab, which shows as a space and a command reads as one', () => {
      // Act
      const clean = texts.clean('a\tb');

      // Assert
      expect(clean).toBe('a\tb');
    });

    it('takes out lone surrogates, so none joins another into a hidden character', () => {
      // Act
      const clean = texts.clean('a\udb40\u200b\udc41b');

      // Assert
      expect(clean).toBe('ab');
    });

    it('leaves a text it cleaned as it is', () => {
      // Arrange
      const once = texts.clean(' a\u200b\n\n \u2028\n\nb\t\udc41 ');

      // Act
      const twice = texts.clean(once);

      // Assert
      expect(twice).toBe(once);
    });
  });

  describe('#hides', () => {
    it.each([
      ['a bidirectional override', 'ls \u202e'],
      ['a zero-width space', 'ls\u200b'],
      ['a carriage return', 'ls\r\npwd'],
      ['a line separator', 'ls\u2028pwd'],
      ['a blank Braille pattern', 'ls\u2800'],
      ['a lone surrogate', 'ls\udc41'],
    ])('finds %s, every time it is asked', (_what, command) => {
      // Act
      const found = [texts.hides(command), texts.hides(command)];

      // Assert
      expect(found).toEqual([true, true]);
    });

    it('finds nothing in a command of letters, tabs, line feeds, accents and emoji', () => {
      // Act
      const found = texts.hides("echo 'olá' \u{1f389}\n\tgrep -c x");

      // Assert
      expect(found).toBe(false);
    });
  });

  describe('#hidesInWords', () => {
    it.each([
      ['a zero-width space', 'Close\u200b them'],
      ['a bidirectional override', 'Close \u202ethem'],
      ['tag characters on their own', 'Close\u{e0041} them'],
      ['a joiner between letters', 'Clo\u200dse them'],
      ['a variation selector after a letter', 'Close\ufe0f them'],
      ['two halves of a character parted by an emoji', 'a\udb40\u{1f389}\udc41'],
    ])('finds %s, every time it is asked', (_what, words) => {
      // Act
      const found = [texts.hidesInWords(words), texts.hidesInWords(words)];

      // Assert
      expect(found).toEqual([true, true]);
    });

    it.each([
      ['an emoji', 'Ship it \u{1f389}'],
      ['a heart drawn as an emoji', 'Thanks \u2764\ufe0f'],
      ['a family joined from several', '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'],
      ['a skin tone and a job', '\u{1f469}\u{1f3fd}\u200d\u{1f4bb}'],
      ['a keycap', 'Step 1\ufe0f\u20e3'],
      ['a flag made of tags', '\u{1f3f4}\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}'],
      ['Windows line ends, tabs and accents', 'Olá\r\n\tação\r\n'],
    ])('finds nothing in %s', (_what, words) => {
      // Act
      const found = texts.hidesInWords(words);

      // Assert
      expect(found).toBe(false);
    });

    describe('in a browser without the `v` flag, such as Safari 16.4', () => {
      const flag = Object.getOwnPropertyDescriptor(RegExp.prototype, 'unicodeSets')!;

      beforeEach(() => {
        Reflect.deleteProperty(RegExp.prototype, 'unicodeSets');
      });

      afterEach(() => {
        Object.defineProperty(RegExp.prototype, 'unicodeSets', flag);
      });

      it('still finds what hides, and warns on a joined emoji rather than miss anything', () => {
        // Arrange
        const older = new PlainTexts();

        // Act
        const found = [
          older.hidesInWords('Close\u200b them'),
          older.hidesInWords('\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'),
          older.hidesInWords('Ship it \u{1f389}\r\n'),
        ];

        // Assert
        expect(found).toEqual([true, true, false]);
      });
    });
  });
});
