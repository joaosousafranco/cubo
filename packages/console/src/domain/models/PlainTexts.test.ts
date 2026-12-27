import { PlainTexts } from './PlainTexts';

const texts = new PlainTexts();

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
  });
});
