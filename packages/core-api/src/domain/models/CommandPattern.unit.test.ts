import { CommandPattern } from './CommandPattern';

/** Notes where each search of a line starts: the steps matching takes. */
class CountingPattern extends CommandPattern {
  readonly searches: number[] = [];

  protected override find(piece: RegExp, line: string, from: number): number | undefined {
    this.searches.push(from);
    return super.find(piece, line, from);
  }
}

describe('CommandPattern', () => {
  describe('happy path', () => {
    it.each([10, 10_000])(
      'searches once for each piece, on from the last, in a line that starts %i commands',
      (count) => {
        // Arrange
        const pattern = new CountingPattern(['git push', '--force']);

        // Act
        const found = pattern.test('git push '.repeat(count));

        // Assert
        expect([found, pattern.searches]).toEqual([false, [0, 8]]);
      },
    );

    it.each([
      ['one after the other', 'git push origin --force', true],
      ['each where it first fits', '--force git push git push --force --force', true],
      ['the other way round', '--force git push', false],
      ['on two lines', 'git push\n--force', false],
      ['together on a later line', 'ls\r\ngit push --force', true],
    ])('finds pieces that stand %s: %j', (_name, text, expected) => {
      // Arrange
      const pattern = new CommandPattern(['git push', '--force']);

      // Act
      const found = [pattern.test(text), pattern.test(text)];

      // Assert
      expect(found).toEqual([expected, expected]);
    });
  });
});
