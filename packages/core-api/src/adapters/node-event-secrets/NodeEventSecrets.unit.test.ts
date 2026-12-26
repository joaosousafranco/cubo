import { NodeEventSecrets } from './NodeEventSecrets';

const secrets = new NodeEventSecrets();

describe('NodeEventSecrets', () => {
  describe('happy path', () => {
    it('makes a secret of "evs_" and 32 random bytes, a new one each time', () => {
      // Arrange & Act
      const [first, second] = [secrets.newSecret(), secrets.newSecret()];

      // Assert
      expect([first, first === second]).toEqual([
        expect.stringMatching(/^evs_[A-Za-z0-9_-]{43}$/),
        false,
      ]);
    });

    it('digests a secret as its sha256 in hex', () => {
      // Arrange & Act
      const digest = secrets.digest('a');

      // Assert
      expect(digest).toBe('ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb');
    });

    it('tells whether two digests are the same, whatever their length', () => {
      // Arrange
      const digest = secrets.digest('a');

      // Act
      const results = [
        secrets.same(digest, digest),
        secrets.same(digest, secrets.digest('b')),
        secrets.same(digest, 'short'),
      ];

      // Assert
      expect(results).toEqual([true, false, false]);
    });
  });
});
