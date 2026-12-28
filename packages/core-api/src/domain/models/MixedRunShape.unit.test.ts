import { MixedRunShape } from './MixedRunShape';

/** Counts how often a run is looked at. */
class CountedShape extends MixedRunShape {
  looked = 0;

  protected override holds(run: string): boolean {
    this.looked += 1;
    return super.holds(run);
  }
}

const shape = () => new CountedShape(/\bkk-([A-Za-z0-9-]{8,})/g, [/\d/, /[A-Z]/]);

describe('MixedRunShape', () => {
  describe('happy path', () => {
    it('marks a run that holds everything it needs, and leaves one that does not', () => {
      // Arrange
      const text = 'a kk-abcDEF12345 b kk-abcdefgh123 c kk-ABCdefghij d';

      // Act
      const shown = shape().replaced(text, () => '[x]');

      // Assert
      expect(shown).toBe('a [x] b kk-abcdefgh123 c kk-ABCdefghij d');
    });

    it('looks at one run once, however often its prefix comes in it', () => {
      // Arrange
      const counted = shape();
      const text = `${'kk-'.repeat(20_000)}1`;

      // Act
      const shown = counted.replaced(text, () => '[x]');

      // Assert
      expect([shown === text, counted.looked]).toEqual([true, 1]);
    });
  });
});
