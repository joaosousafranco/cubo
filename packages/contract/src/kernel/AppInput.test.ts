import { AppInput } from './AppInput';
import { MAX_APP_INPUT } from './Apps';

describe('AppInput', () => {
  const appInput = new AppInput();

  describe('happy path', () => {
    it.each([
      ['an id', 'card-7'],
      ['shell words, which never reach the shell', 'card-7; rm -rf ~'],
      ['tabs and line breaks', 'a\tb\r\nc'],
      ['the longest input', 'x'.repeat(MAX_APP_INPUT)],
      ['letters of any language', 'cartão ✓'],
    ])('lets %s reach a command', (_, input) => {
      // Act
      const problem = appInput.problem(input);

      // Assert
      expect(problem).toBeUndefined();
    });
  });

  describe('error handling', () => {
    it.each([
      ['a NUL', 'card\u00007', 'control'],
      ['a control character', 'card\u001b[2J', 'control'],
      ['a DEL', 'card\u007f', 'control'],
      ['an input that is too long', 'x'.repeat(MAX_APP_INPUT + 1), 'tooLong'],
      // The limit counts UTF-16 code units, as the console does: 101 emoji are 202.
      ['101 emoji', '🃏'.repeat(101), 'tooLong'],
    ] as const)('refuses %s', (_, input, expected) => {
      // Act
      const problem = appInput.problem(input);

      // Assert
      expect(problem).toBe(expected);
    });
  });
});
