import { DEDUPE_WINDOW_MS, EventLogs, MAX_HISTORY_LINES, MAX_SEEN_IDS } from './EventLogs';
import type { EventLog } from './EventSource';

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

    it('refuses an id seen within 24 hours, and takes it again at the window’s end', () => {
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

    it('counts what a source took on a day: accepted and refused, each event once', () => {
      // Arrange
      const lines = [
        { at: at(0), outcome: 'round' },
        { at: at(1), outcome: 'queued' },
        { at: at(2), outcome: 'held' },
        { at: at(3), outcome: 'noMatch' },
        { at: at(4), outcome: 'paused' },
        { at: at(5), outcome: 'refused', reason: 'shape' },
        { at: at(6), outcome: 'duplicate' },
        { at: at(7), outcome: 'lost' },
        { at: at(8), outcome: 'refused', reason: 'ids-evicted' },
        { at: at(9), outcome: 'round', reason: 'hours-opened' },
        { at: at(10), outcome: 'queued', reason: 'round-failed' },
      ] as const;
      const log = lines.reduce(
        (current, line) => logs.withHistory(current, line),
        logs.empty('s1'),
      );

      // Act
      const counts = logs.countsOn(log, at(10));

      // Assert
      expect(counts).toEqual({ accepted: 5, refused: 2 });
    });

    it('counts past the 100 lines the history keeps', () => {
      // Arrange
      const log = Array.from({ length: MAX_HISTORY_LINES + 50 }).reduce<EventLog>(
        (current) => logs.withHistory(current, { at: NOW, outcome: 'round' }),
        logs.empty('s1'),
      );

      // Act
      const counts = logs.countsOn(log, NOW);

      // Assert
      expect({ counts, lines: log.history.length }).toEqual({
        counts: { accepted: MAX_HISTORY_LINES + 50, refused: 0 },
        lines: MAX_HISTORY_LINES,
      });
    });

    it('leaves a line of an event already counted out of the totals', () => {
      // Arrange
      const first = logs.withHistory(logs.empty('s1'), { at: NOW, outcome: 'round' });

      // Act
      const log = logs.withHistory(first, { at: NOW, outcome: 'queued' }, false);

      // Assert
      expect({ counts: logs.countsOn(log, NOW), lines: log.history.length }).toEqual({
        counts: { accepted: 1, refused: 0 },
        lines: 2,
      });
    });

    it('starts the totals again on a new day, and reads another day as none', () => {
      // Arrange
      const nextDay = new Date(Date.parse(NOW) + 48 * 3_600_000).toISOString();
      const yesterday = logs.withHistory(logs.empty('s1'), { at: NOW, outcome: 'round' });

      // Act
      const today = logs.withHistory(yesterday, { at: nextDay, outcome: 'duplicate' });

      // Assert
      expect([logs.countsOn(today, nextDay), logs.countsOn(yesterday, nextDay)]).toEqual([
        { accepted: 0, refused: 1 },
        { accepted: 0, refused: 0 },
      ]);
    });

    it('counts nothing for a source with no history', () => {
      // Arrange & Act
      const counts = logs.countsOn(logs.empty('s1'), NOW);

      // Assert
      expect(counts).toEqual({ accepted: 0, refused: 0 });
    });

    it('starts a day at midnight on this computer', () => {
      // Arrange
      const noon = new Date(2026, 11, 25, 12, 30, 15, 500);

      // Act
      const start = logs.startOfDay(noon.toISOString());

      // Assert
      expect(start).toBe(new Date(2026, 11, 25, 0, 0, 0, 0).toISOString());
    });
  });
});
