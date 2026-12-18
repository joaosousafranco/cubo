import { FileSystemErrors } from './FileSystemErrors';

describe('FileSystemErrors', () => {
  const errors = new FileSystemErrors();

  describe('happy path', () => {
    it.each([
      [Object.assign(new Error('busy'), { code: 'EBUSY' }), 'EBUSY'],
      [Object.assign(new Error('odd'), { code: 5 }), ''],
      [new Error('plain'), ''],
      ['text', ''],
    ])('reads the code of %j', (error, expected) => {
      // Act
      const code = errors.codeOf(error);

      // Assert
      expect(code).toBe(expected);
    });

    it.each([
      [new Error('broke'), 'broke'],
      ['text', 'text'],
    ])('reads what %j says', (error, expected) => {
      // Act
      const message = errors.messageOf(error);

      // Assert
      expect(message).toBe(expected);
    });
  });
});
