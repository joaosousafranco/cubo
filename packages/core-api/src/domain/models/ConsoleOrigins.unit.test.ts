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

      it('allows the origins listed for a remote office, https included', () => {
        // Arrange
        const origins = new ConsoleOrigins();
        origins.listen({ host: '0.0.0.0', port: 4517 }, false, ['https://office.example']);

        // Act
        const allowed = origins.allows('https://office.example');

        // Assert
        expect(allowed).toBe(true);
      });
    });

    describe('error handling', () => {
      it.each([
        ['another port', 'http://127.0.0.1:5173'],
        ['none', undefined],
        ['an opaque one', 'null'],
        ['another scheme', 'https://127.0.0.1:4517'],
      ])('refuses %s', (_name, origin) => {
        // Arrange
        const origins = new ConsoleOrigins();
        origins.listen({ host: '127.0.0.1', port: 4517 }, false);

        // Act
        const allowed = origins.allows(origin);

        // Assert
        expect(allowed).toBe(false);
      });

      it('refuses an origin that is neither the address the office was given nor listed, though it is the request’s own host', () => {
        // Arrange
        const origins = new ConsoleOrigins();
        origins.listen({ host: '0.0.0.0', port: 4517 }, false, ['https://office.example']);

        // Act
        const allowed = origins.allows('http://rebound.example:4517');

        // Assert
        expect(allowed).toBe(false);
      });

      it('ignores the listed origins when only this computer may reach the office', () => {
        // Arrange
        const origins = new ConsoleOrigins();
        origins.listen({ host: '127.0.0.1', port: 4517 }, false, ['https://office.example']);

        // Act
        const allowed = origins.allows('https://office.example');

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
