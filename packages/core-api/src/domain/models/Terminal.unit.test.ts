import { TestModels } from '../../../test/TestModels';
import { EMPTY_HISTORY, MAX_HISTORY_CHARS } from './Terminal';

const models = new TestModels();

describe('Terminal', () => {
  describe('appendOutput', () => {
    it('adds the output and numbers the batch', () => {
      // Arrange
      const history = models.terminal.appendOutput(EMPTY_HISTORY, 'one ');

      // Act
      const next = models.terminal.appendOutput(history, 'two');

      // Assert
      expect(next).toEqual({ text: 'one two', seq: 2 });
    });

    it('keeps only the newest output once there is too much', () => {
      // Arrange
      const history = { text: 'a'.repeat(MAX_HISTORY_CHARS), seq: 7 };

      // Act
      const next = models.terminal.appendOutput(history, 'bc');

      // Assert
      expect([next.text.length, next.text.endsWith('abc'), next.seq]).toEqual([
        MAX_HISTORY_CHARS,
        true,
        8,
      ]);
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
      const found = models.terminal.oscTitle(data);

      // Assert
      expect(found).toBe(title);
    });
  });

  describe('plainText', () => {
    it('drops colours, titles and cursor moves and unifies line ends', () => {
      // Arrange
      const data = '\u001b]0;title\u0007\u001b[1;32mgreen\u001b[0m\r\nnext\rline\u001b=';

      // Act
      const text = models.terminal.plainText(data);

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
      const typed = models.terminal.keysToInput(keys);

      // Assert
      expect(typed).toBe(input);
    });
  });
});
