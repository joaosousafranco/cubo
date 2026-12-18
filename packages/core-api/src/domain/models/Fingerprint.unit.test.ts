import { describe, expect, it } from 'vitest';
import { TestModels } from '../../../test/TestModels';

const models = new TestModels();

describe('Fingerprint', () => {
  describe('fingerprint', () => {
    it('is eight hex digits that follow the text', () => {
      // Arrange
      const text = 'Review a change';

      // Act
      const once = models.fingerprint.fingerprint(text);
      const again = models.fingerprint.fingerprint(text);
      const other = models.fingerprint.fingerprint(`${text}.`);

      // Assert
      expect(once).toMatch(/^[0-9a-f]{8}$/);
      expect(again).toBe(once);
      expect(other).not.toBe(once);
    });

    it('pads a small hash with zeros', () => {
      // Arrange
      const empty = '';

      // Act
      const value = models.fingerprint.fingerprint(empty);

      // Assert
      expect(value).toBe('811c9dc5');
    });
  });
});
