import { DEDUPE_WINDOW_MS, EventLogs, MAX_HISTORY_LINES, MAX_SEEN_IDS } from './EventLogs';

const logs = new EventLogs();
const NOW = '2026-12-25T10:00:00.000Z';
const at = (ms: number) => new Date(Date.parse(NOW) + ms).toISOString();

describe('EventLogs', () => {
  describe('happy path', () => {
    it('keeps an id for 24 hours', () => {
      // Arrange
      const hours = 24;

      // Act
      const window = DEDUPE_WINDOW_MS;

      // Assert
      expect(window).toBe(hours * 3_600_000);
    });

    it('starts empty', () => {
      // Arrange & Act
      const log = logs.empty('s1');

      // Assert
      expect(log).toEqual({ id: 's1', seen: [], history: [], held: [] });
    });

    it('refuses an id seen within 24 hours, and takes it again at the window’s end (AC-10)', () => {
      // Arrange
      const { log } = logs.withSeen(logs.empty('s1'), 'd1', NOW);

      // Act
      const results = [
        logs.isSeen(log, 'd1', at(DEDUPE_WINDOW_MS - 1)),
        logs.isSeen(log, 'd1', at(DEDUPE_WINDOW_MS)),
        logs.isSeen(log, 'other', NOW),
      ];

      // Assert
      expect(results).toEqual([true, false, false]);
    });

    it('stamps the last event, forgets ids past the window and remembers an id once', () => {
      // Arrange
      const first = logs.withSeen(logs.empty('s1'), 'old', NOW).log;

      // Act
      const later = logs.withSeen(first, 'new', at(DEDUPE_WINDOW_MS + 1)).log;
      const again = logs.withSeen(later, 'new', at(DEDUPE_WINDOW_MS + 2)).log;

      // Assert
      expect(again.seen).toEqual([{ digest: 'new', at: at(DEDUPE_WINDOW_MS + 2) }]);
      expect(again.lastEventAt).toBe(at(DEDUPE_WINDOW_MS + 2));
    });

    it('evicts the oldest id at the cap, and says so', () => {
      // Arrange
      const full = {
        ...logs.empty('s1'),
        seen: Array.from({ length: MAX_SEEN_IDS }, (_, index) => ({
          digest: `d${index}`,
          at: NOW,
        })),
      };

      // Act
      const { log, evicted } = logs.withSeen(full, 'fresh', at(1));

      // Assert
      expect({
        evicted,
        size: log.seen.length,
        first: log.seen[0]?.digest,
        last: log.seen.at(-1)?.digest,
      }).toEqual({
        evicted: true,
        size: MAX_SEEN_IDS,
        first: 'd1',
        last: 'fresh',
      });
    });

    it('keeps the last hundred history lines', () => {
      // Arrange
      let log = logs.empty('s1');

      // Act
      for (let index = 0; index < MAX_HISTORY_LINES + 5; index += 1)
        log = logs.withHistory(log, { at: NOW, outcome: 'round', id: String(index) });

      // Assert
      expect([log.history.length, log.history[0]?.id, log.history.at(-1)?.id]).toEqual([
        100,
        '5',
        '104',
      ]);
    });

    it('keeps what waits for a round', () => {
      // Arrange & Act
      const log = logs.withHeld(logs.empty('s1'), [{ taskId: 't1', type: 'a', id: '1' }]);

      // Assert
      expect(log.held).toEqual([{ taskId: 't1', type: 'a', id: '1' }]);
    });
  });
});
