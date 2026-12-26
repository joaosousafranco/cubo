import { ConsoleOrigins } from './ConsoleOrigins';

describe('ConsoleOrigins', () => {
  describe('#allows', () => {
    describe('happy path', () => {
      it.each(['http://127.0.0.1:4517', 'http://localhost:4517', 'http://[::1]:4517'])(
        'allows the console at %s when only this computer may reach the office',
        (origin) => {
          // Arrange
          const origins = new ConsoleOrigins();
          origins.listen({ host: '127.0.0.1', port: 4517 }, false);

          // Act
          const allowed = origins.allows(origin);

          // Assert
          expect(allowed).toBe(true);
        },
      );

      it('allows the dev console one port up, only in development', () => {
        // Arrange
        const production = new ConsoleOrigins();
        production.listen({ host: '127.0.0.1', port: 4517 }, false);
        const development = new ConsoleOrigins();
        development.listen({ host: '127.0.0.1', port: 4517 }, true);

        // Act
        const results = [production, development].map((origins) =>
          origins.allows('http://127.0.0.1:4518'),
        );

        // Assert
        expect(results).toEqual([false, true]);
      });

      it.each([
        ['office.example', 'http://office.example:4517'],
        ['fe80::1', 'http://[fe80::1]:4517'],
      ])('allows the address a remote office was given (%s)', (host, origin) => {
        // Arrange
        const origins = new ConsoleOrigins();
        origins.listen({ host, port: 4517 }, false);

        // Act
        const allowed = origins.allows(origin);

        // Assert
        expect(allowed).toBe(true);
      });

      it('allows the host a request was sent to when the office listens for remote access', () => {
        // Arrange
        const origins = new ConsoleOrigins();
        origins.listen({ host: '0.0.0.0', port: 4517 }, false);

        // Act
        const allowed = origins.allows('http://192.168.1.5:4517', '192.168.1.5:4517');

        // Assert
        expect(allowed).toBe(true);
      });
    });

    describe('error handling', () => {
      it.each([
        ['another port', 'http://127.0.0.1:5173', undefined],
        ['none', undefined, undefined],
        ['an opaque one', 'null', undefined],
        ['another scheme', 'https://127.0.0.1:4517', undefined],
        [
          'a request’s own host, when only this computer may reach the office',
          'http://evil.example:4517',
          'evil.example:4517',
        ],
      ])('refuses %s', (_name, origin, host) => {
        // Arrange
        const origins = new ConsoleOrigins();
        origins.listen({ host: '127.0.0.1', port: 4517 }, false);

        // Act
        const allowed = origins.allows(origin, host);

        // Assert
        expect(allowed).toBe(false);
      });

      it('allows nothing until the office listens', () => {
        // Arrange
        const origins = new ConsoleOrigins();

        // Act
        const allowed = origins.allows('http://127.0.0.1:4517');

        // Assert
        expect(allowed).toBe(false);
      });
    });
  });
});
