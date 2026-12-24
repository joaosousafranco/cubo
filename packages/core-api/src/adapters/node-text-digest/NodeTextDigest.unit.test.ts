import { NodeTextDigest } from './NodeTextDigest';

describe('NodeTextDigest', () => {
  describe('happy path', () => {
    it('digests a text as its sha256 in hex', () => {
      // Arrange
      const digest = new NodeTextDigest();

      // Act
      const result = digest.digest('a');

      // Assert
      expect(result).toBe('ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb');
    });

    it('digests different texts differently', () => {
      // Arrange
      const digest = new NodeTextDigest();

      // Act
      const results = [digest.digest('a'), digest.digest('b')];

      // Assert
      expect(results[0]).not.toBe(results[1]);
    });
  });
});
