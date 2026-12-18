import {
  Compaction,
  type CompactionRecord,
  DEFAULT_COMPACTION,
  MAX_COMPACTIONS_KEPT,
} from './Compaction';

describe('Compaction', () => {
  const compaction = new Compaction();
  describe('effectiveLimit', () => {
    it('caps a limit at 80% of the window', () => {
      // Act
      const limit = compaction.effectiveLimit({ enabled: true, tokens: 200_000 }, 200_000);

      // Assert
      expect(limit).toBe(160_000);
    });

    it('keeps the setting when the window is larger', () => {
      // Act
      const limit = compaction.effectiveLimit({ enabled: true, tokens: 200_000 }, 1_000_000);

      // Assert
      expect(limit).toBe(200_000);
    });

    it('keeps the setting when the window is unknown', () => {
      // Act
      const limit = compaction.effectiveLimit({ enabled: true, tokens: 150_000 }, 0);

      // Assert
      expect(limit).toBe(150_000);
    });

    it('has no limit when it is off', () => {
      // Act
      const limit = compaction.effectiveLimit({ enabled: false, tokens: 150_000 }, 1_000_000);

      // Assert
      expect(limit).toBeUndefined();
    });
  });

  describe('detectCompactCommand', () => {
    it('finds compact, ignoring case and a leading slash', () => {
      // Act
      const command = compaction.detectCompactCommand([{ name: 'review' }, { name: '/Compact' }]);

      // Assert
      expect(command).toBe('Compact');
    });

    it('finds compress', () => {
      // Act
      const command = compaction.detectCompactCommand([
        { name: 'compress', description: 'Shrink' },
      ]);

      // Assert
      expect(command).toBe('compress');
    });

    it('finds none among other commands', () => {
      // Act
      const command = compaction.detectCompactCommand([{ name: 'review' }]);

      // Assert
      expect(command).toBeUndefined();
    });
  });

  describe('compactCommandFor', () => {
    const advertised = [{ name: 'compact' }];

    it('uses the named command without its slash', () => {
      // Act
      const command = compaction.compactCommandFor({ mode: 'command', command: ' /squash ' }, []);

      // Assert
      expect(command).toBe('squash');
    });

    it('uses none when compaction is off', () => {
      // Act
      const command = compaction.compactCommandFor({ mode: 'off' }, advertised);

      // Assert
      expect(command).toBeUndefined();
    });

    it('uses the detected command in auto mode or when unset', () => {
      // Act
      const auto = compaction.compactCommandFor({ mode: 'auto' }, advertised);
      const unset = compaction.compactCommandFor(undefined, advertised);

      // Assert
      expect(auto).toBe('compact');
      expect(unset).toBe('compact');
    });
  });

  describe('contextFill', () => {
    it('rounds the share of the window in use', () => {
      // Act
      const fill = compaction.contextFill({ used: 352_000, size: 1_000_000 });

      // Assert
      expect(fill).toBe(35);
    });

    it('never goes over 100', () => {
      // Act
      const fill = compaction.contextFill({ used: 1_200, size: 1_000 });

      // Assert
      expect(fill).toBe(100);
    });

    it('has none without a window or without usage', () => {
      // Act
      const noWindow = compaction.contextFill({ used: 10, size: 0 });
      const noUsage = compaction.contextFill(undefined);

      // Assert
      expect(noWindow).toBeUndefined();
      expect(noUsage).toBeUndefined();
    });
  });

  describe('fillTone', () => {
    it.each([
      [100_000, 'normal'],
      [150_000, 'warning'],
      [200_000, 'danger'],
    ] as const)('reads %i of a large window as %s', (used, tone) => {
      // Act
      const read = compaction.fillTone({ used, size: 1_000_000 }, DEFAULT_COMPACTION);

      // Assert
      expect(read).toBe(tone);
    });

    it('ignores a limit that is off', () => {
      // Arrange
      const settings = { ...DEFAULT_COMPACTION, midTurn: { enabled: false, tokens: 200_000 } };

      // Act
      const read = compaction.fillTone({ used: 250_000, size: 1_000_000 }, settings);

      // Assert
      expect(read).toBe('warning');
    });
  });

  describe('keepCompaction', () => {
    const record = (before: number): CompactionRecord => ({
      at: '2026-12-16T10:00:00.000Z',
      reason: 'mid-turn',
      before,
      after: 40_000,
    });

    it('starts a history', () => {
      // Act
      const history = compaction.keepCompaction(undefined, record(1));

      // Assert
      expect(history).toEqual([record(1)]);
    });

    it('keeps only the newest records, newest last', () => {
      // Arrange
      const full = Array.from({ length: MAX_COMPACTIONS_KEPT }, (_, index) => record(index));

      // Act
      const history = compaction.keepCompaction(full, record(99));

      // Assert
      expect(history).toHaveLength(MAX_COMPACTIONS_KEPT);
      expect(history[0]).toEqual(record(1));
      expect(history.at(-1)).toEqual(record(99));
    });
  });
});
