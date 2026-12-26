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

    it('trims the ends', () => {
      // Act
      const clean = texts.clean('  jq \n');

      // Assert
      expect(clean).toBe('jq');
    });
  });
});
