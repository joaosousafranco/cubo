import { DocsCopy } from './DocsCopy';

const dictionary = {
  nav: { review: 'Review' },
  docs: { x: 'Open {nav.review} then {nav.review}.' },
};

describe('DocsCopy', () => {
  describe('Behavior', () => {
    it('reads a dotted key, and nothing for one the dictionary lacks', () => {
      // Arrange
      const copy = new DocsCopy(dictionary);

      // Act
      const read = [
        copy.text('nav.review'),
        copy.text('nav.nothing'),
        copy.text('nav'),
        copy.text('docs.x.deeper'),
      ];

      // Assert
      expect(read).toEqual(['Review', '', '', '']);
    });

    it('cuts a text into words and chips named as the screen shows them', () => {
      // Arrange
      const copy = new DocsCopy(dictionary);

      // Act
      const parts = copy.parts(copy.text('docs.x'));

      // Assert
      expect(parts).toEqual([
        { text: 'Open ' },
        { chip: 'Review' },
        { text: ' then ' },
        { chip: 'Review' },
        { text: '.' },
      ]);
    });

    it('reads a text as plain words for the search', () => {
      // Arrange
      const copy = new DocsCopy(dictionary);

      // Act
      const plain = copy.plain(copy.text('docs.x'));

      // Assert
      expect(plain).toBe('Open Review then Review.');
    });
  });
});
