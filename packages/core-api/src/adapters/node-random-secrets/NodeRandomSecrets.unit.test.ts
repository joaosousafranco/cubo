import { NodeRandomSecrets } from './NodeRandomSecrets';

describe('NodeRandomSecrets', () => {
  describe('#bytes', () => {
    describe('happy path', () => {
      it('writes the requested bytes in base64url, a different secret each time', () => {
        // Arrange
        const secrets = new NodeRandomSecrets();

        // Act
        const [first, second] = [secrets.bytes(32), secrets.bytes(32)];

        // Assert
        expect({
          shape: [first, second].map((secret) => /^[A-Za-z0-9_-]{43}$/.test(secret)),
          different: first !== second,
        }).toEqual({ shape: [true, true], different: true });
      });
    });
  });
});
