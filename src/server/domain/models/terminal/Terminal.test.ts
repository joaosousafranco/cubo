import { appendOutput, EMPTY_HISTORY, keysToInput, MAX_HISTORY_CHARS, oscTitle, plainText } from './Terminal';

describe('Terminal', () => {
  describe('appendOutput', () => {
    it('adds the output and numbers the batch', () => {
      // Arrange
      const history = appendOutput(EMPTY_HISTORY, 'one ');

      // Act
      const next = appendOutput(history, 'two');

      // Assert
      expect(next).toEqual({ text: 'one two', seq: 2 });
    });

    it('keeps only the newest output once there is too much', () => {
      // Arrange
      const history = { text: 'a'.repeat(MAX_HISTORY_CHARS), seq: 7 };

      // Act
      const next = appendOutput(history, 'bc');

      // Assert
      expect([next.text.length, next.text.endsWith('abc'), next.seq]).toEqual([MAX_HISTORY_CHARS, true, 8]);
    });
  });

  describe('oscTitle', () => {
    it.each([
      ['\u001b]0;first\u0007text\u001b]2; second \u001b\\', 'second'],
      ['\u001b]2;only\u0007', 'only'],
      ['no title here', undefined],
      ['\u001b]0;  \u0007', undefined],
    ])('finds the window title in %j', (data, title) => {
      // Act
      const found = oscTitle(data);

      // Assert
      expect(found).toBe(title);
    });
  });

  describe('plainText', () => {
    it('drops colours, titles and cursor moves and unifies line ends', () => {
      // Arrange
      const data = '\u001b]0;title\u0007\u001b[1;32mgreen\u001b[0m\r\nnext\rline\u001b=';

      // Act
      const text = plainText(data);

      // Assert
      expect(text).toBe('green\nnext\nline');
    });
  });

  describe('keysToInput', () => {
    it.each([
      ['ls{enter}', 'ls\r'],
      ['{ctrl-c}', '\u0003'],
      ['{CTRL-D}', '\u0004'],
      ['{tab}{esc}{backspace}{space}', '\t\u001b\u007f '],
      ['{up}{down}{right}{left}', '\u001b[A\u001b[B\u001b[C\u001b[D'],
      ['{unknown} stays', '{unknown} stays'],
    ])('types %j', (keys, input) => {
      // Act
      const typed = keysToInput(keys);

      // Assert
      expect(typed).toBe(input);
    });
  });
});
