import { Tokens } from './Tokens';

const turn = { input: 10, output: 5, cachedRead: 30, cachedWrite: 10, total: 55 };

describe('Tokens', () => {
  const tokens = new Tokens();
  describe('withTurn', () => {
    it('starts the count from the first turn', () => {
      // Act
      const cache = tokens.withTurn(undefined, turn);

      // Assert
      expect(cache).toEqual({ read: 30, input: 50 });
    });

    it('adds a turn to the count so far', () => {
      // Act
      const cache = tokens.withTurn({ read: 30, input: 50 }, turn);

      // Assert
      expect(cache).toEqual({ read: 60, input: 100 });
    });
  });

  describe('cacheHitRate', () => {
    it('gives the share of input read from the cache', () => {
      // Act
      const rate = tokens.cacheHitRate({ read: 30, input: 60 });

      // Assert
      expect(rate).toBe(0.5);
    });

    it('has none before any input', () => {
      // Act
      const rates = [tokens.cacheHitRate(undefined), tokens.cacheHitRate({ read: 0, input: 0 })];

      // Assert
      expect(rates).toEqual([undefined, undefined]);
    });
  });
});
