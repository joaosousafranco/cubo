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

    it('makes a signing key of "evk_" and 32 random bytes, apart from a secret and new each time', () => {
      // Arrange & Act
      const [first, second] = [secrets.newSigningKey(), secrets.newSigningKey()];

      // Assert
      expect([first, first === second]).toEqual([
        expect.stringMatching(/^evk_[A-Za-z0-9_-]{43}$/),
        false,
      ]);
    });

    it('signs a message with HMAC-SHA256 in hex', () => {
      // Arrange & Act
      const signature = secrets.sign(
        'key',
        Buffer.from('The quick brown fox jumps over the lazy dog'),
      );

      // Assert
      expect(signature).toBe('f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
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
