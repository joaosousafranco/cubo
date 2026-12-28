import { MAX_NESTING, NestedInput } from './NestedInput';

/** `value` inside `levels` lists. */
const nested = (levels: number, value: unknown = 1) => {
  let held = value;
  for (let level = 0; level < levels; level += 1) held = [held];
  return held;
};

describe('NestedInput', () => {
  describe('happy path', () => {
    it.each<[string, unknown, boolean]>([
      ['a plain text', 'ls', false],
      ['nothing', null, false],
      ['as many levels as are read', nested(MAX_NESTING), false],
      ['one level more', nested(MAX_NESTING + 1), true],
      ['the deep part beside a shallow one', { a: 1, b: nested(MAX_NESTING) }, true],
    ])('tells whether %s is nested too deeply', (_case, value, expected) => {
      // Act
      const tooDeep = new NestedInput(value).tooDeep();

      // Assert
      expect(tooDeep).toBe(expected);
    });

    it('counts the characters of every key and text, at any depth', () => {
      // Arrange
      const value = { key: ['ab', 12, true, null], other: { deeper: 'cde' } };

      // Act
      const length = new NestedInput(value).length();

      // Assert
      expect(length).toBe('keyab12truenullotherdeepercde'.length);
    });

    it('gives every key and value in the order they stand, the empty ones too', () => {
      // Arrange
      const value = { first: ['a', null, ''], second: { timeout: 9, third: {} } };

      // Act
      const words = new NestedInput(value).words();

      // Assert
      expect(words).toEqual(['first', 'a', 'null', '', 'second', 'timeout', '9', 'third']);
    });

    it('reads a value far deeper than the stack would hold', () => {
      // Arrange
      const value = nested(100_000, 'x');

      // Act
      const read = [new NestedInput(value).tooDeep(), new NestedInput(value).length()];

      // Assert
      expect(read).toEqual([true, 1]);
    });
  });
});
