import { RawFileToken } from './RawFileToken';

describe('RawFileToken', () => {
  describe('#token', () => {
    describe('happy path', () => {
      it('is a random token, the same for as long as the office runs', () => {
        // Arrange
        const raw = new RawFileToken();

        // Act
        const first = raw.token();
        const second = raw.token();

        // Assert
        expect({ strong: /^[A-Za-z0-9_-]{32}$/.test(first), same: first === second }).toEqual({
          strong: true,
          same: true,
        });
      });

      it('is new for each office start', () => {
        // Act
        const tokens = [new RawFileToken().token(), new RawFileToken().token()];

        // Assert
        expect(tokens[0]).not.toBe(tokens[1]);
      });
    });
  });
});
