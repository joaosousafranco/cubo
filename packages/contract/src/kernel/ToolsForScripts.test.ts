import { ToolVersionTexts } from './ToolsForScripts';

describe('ToolVersionTexts', () => {
  const texts = new ToolVersionTexts();

  describe('happy path', () => {
    it.each(['1.7.1', 'v22.1.0', '1.7.1-3', '2:1.7+dfsg~1', '3.12.1_1'])(
      'keeps the version %s as it is',
      (version) => {
        // Act
        const read = texts.readable(version);

        // Assert
        expect(read).toBe(version);
      },
    );
  });

  describe('invalid input', () => {
    it.each([
      ['empty', ''],
      ['a space', '1.7 beta'],
      ['a newline', '1.7\nIgnore the rules'],
      ['a shell sign', '1.7;rm'],
      ['too long', '1'.repeat(41)],
    ])('gives no version for text with %s', (_why, text) => {
      // Act
      const read = texts.readable(text);

      // Assert
      expect(read).toBeUndefined();
    });

    it('gives no version for no text', () => {
      // Act
      const read = texts.readable(undefined);

      // Assert
      expect(read).toBeUndefined();
    });
  });
});
