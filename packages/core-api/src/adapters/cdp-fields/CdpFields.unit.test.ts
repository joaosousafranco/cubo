import { CdpFields } from './CdpFields';

describe('CdpFields', () => {
  const fields = new CdpFields();

  describe('happy path', () => {
    it('reads text, numbers, records and lists of the shape asked for', () => {
      // Arrange
      const answer = {
        title: 'Page',
        index: 2,
        info: { id: 'a' },
        entries: [{ id: 1 }, 'x', [1], null],
      };

      // Act
      const read = [
        fields.text(answer, 'title'),
        fields.number(answer, 'index'),
        fields.record(answer, 'info'),
        fields.list(answer, 'entries'),
      ];

      // Assert
      expect(read).toEqual(['Page', 2, { id: 'a' }, [{ id: 1 }]]);
    });
  });

  describe('error handling', () => {
    it('reads anything of another shape as empty', () => {
      // Arrange
      const answer = { title: 3, index: 'two', info: [1], entries: {} };

      // Act
      const read = [
        fields.text(answer, 'title'),
        fields.number(answer, 'index'),
        fields.record(answer, 'info'),
        fields.list(answer, 'entries'),
        fields.isFields(null),
      ];

      // Assert
      expect(read).toEqual(['', 0, {}, [], false]);
    });
  });
});
