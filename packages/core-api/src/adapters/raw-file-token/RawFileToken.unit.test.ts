import { RawFileToken } from './RawFileToken';

describe('RawFileToken', () => {
  describe('#tokenFor', () => {
    describe('happy path', () => {
      it('is a strong token, the same for a workspace for as long as the office runs', () => {
        // Arrange
        const raw = new RawFileToken();

        // Act
        const first = raw.tokenFor('floor-1', 'floor');
        const second = raw.tokenFor('floor-1', 'floor');

        // Assert
        expect({ strong: /^[A-Za-z0-9_-]{43}$/.test(first), same: first === second }).toEqual({
          strong: true,
          same: true,
        });
      });

      it('is new for each office start', () => {
        // Act
        const tokens = [
          new RawFileToken().tokenFor('floor-1', 'floor'),
          new RawFileToken().tokenFor('floor-1', 'floor'),
        ];

        // Assert
        expect(tokens[0]).not.toBe(tokens[1]);
      });

      it('differs for each floor and each workspace, however the ids run together', () => {
        // Arrange
        const raw = new RawFileToken();

        // Act
        const tokens = new Set([
          raw.tokenFor('floor-1', 'floor'),
          raw.tokenFor('floor-2', 'floor'),
          raw.tokenFor('floor-1', 'task-1'),
          raw.tokenFor('floor-1/task', '1'),
          raw.tokenFor('floor-1', 'task/1'),
        ]);

        // Assert
        expect(tokens.size).toBe(5);
      });
    });
  });

  describe('#accepts', () => {
    describe('happy path', () => {
      it('accepts the token of the workspace it is asked for', () => {
        // Arrange
        const raw = new RawFileToken();

        // Act
        const accepted = raw.accepts(raw.tokenFor('floor-1', 'floor'), 'floor-1', 'floor');

        // Assert
        expect(accepted).toBe(true);
      });
    });

    describe('unhappy path', () => {
      it.each([
        ['another floor', 'floor-2', 'floor'],
        ['another workspace', 'floor-1', 'task-1'],
      ])('refuses the token of a workspace for %s', (_name, floorId, workspaceId) => {
        // Arrange
        const raw = new RawFileToken();

        // Act
        const accepted = raw.accepts(raw.tokenFor('floor-1', 'floor'), floorId, workspaceId);

        // Assert
        expect(accepted).toBe(false);
      });

      it.each([
        ['empty', ''],
        ['short', 'abc'],
        ['of another office start', new RawFileToken().tokenFor('floor-1', 'floor')],
      ])('refuses a token that is %s', (_name, token) => {
        // Arrange
        const raw = new RawFileToken();

        // Act
        const accepted = raw.accepts(token, 'floor-1', 'floor');

        // Assert
        expect(accepted).toBe(false);
      });
    });
  });
});
