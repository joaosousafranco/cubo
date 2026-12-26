import { FixedClock, TEST_NOW } from '../../../test/TestSystem';
import {
  EVENT_FLOOD_EVENTS,
  EVENT_FLOOD_WINDOW_MS,
  EVENT_PREAUTH_PER_MINUTE,
  EVENT_SOURCE_PER_MINUTE,
  EventRateLimits,
  HOUR_MS,
  MINUTE_MS,
} from './EventRateLimits';
import { EventTooManyFailure } from './EventTooManyFailure';

const advance = (clock: FixedClock, ms: number) =>
  clock.set(new Date(Date.parse(clock.now()) + ms).toISOString());

describe('EventRateLimits', () => {
  describe('happy path', () => {
    it('lets a source take 60 authenticated requests in a minute, then asks the sender to wait', () => {
      // Arrange
      const clock = new FixedClock(TEST_NOW);
      const limits = new EventRateLimits(clock);

      // Act
      const taken = Array.from(
        { length: EVENT_SOURCE_PER_MINUTE },
        () => limits.takeSource('s1')[1],
      );
      advance(clock, 10_000);
      const [, refused] = limits.takeSource('s1');
      const [, otherSource] = limits.takeSource('s2');
      advance(clock, MINUTE_MS - 10_000);
      const [, later] = limits.takeSource('s1');

      // Assert
      expect({ taken: taken.filter(Boolean), refused, otherSource, later }).toEqual({
        taken: [],
        refused: new EventTooManyFailure(50),
        otherSource: undefined,
        later: undefined,
      });
    });

    it('counts all unauthenticated requests together, apart from any source’s own count', () => {
      // Arrange
      const clock = new FixedClock(TEST_NOW);
      const limits = new EventRateLimits(clock);

      // Act
      for (let n = 0; n < EVENT_PREAUTH_PER_MINUTE; n += 1) limits.takePreAuth();
      const [, refused] = limits.takePreAuth();
      const [, source] = limits.takeSource('s1');
      advance(clock, MINUTE_MS);
      const [, again] = limits.takePreAuth();

      // Assert
      expect({ refused, source, again }).toEqual({
        refused: new EventTooManyFailure(60),
        source: undefined,
        again: undefined,
      });
    });

    it('lets an automation start 12 rounds an hour on events, even rounds whose send failed, and one more as the hour passes', () => {
      // Arrange
      const clock = new FixedClock(TEST_NOW);
      const limits = new EventRateLimits(clock);

      // Act
      const results: boolean[] = [];
      for (let n = 0; n < 12; n += 1) {
        results.push(limits.roundAllowed('t1'));
        limits.noteRound('t1');
      }
      const full = limits.roundAllowed('t1');
      const other = limits.roundAllowed('t2');
      advance(clock, HOUR_MS);
      const open = limits.roundAllowed('t1');

      // Assert
      expect({ allowed: results.every(Boolean), full, other, open }).toEqual({
        allowed: true,
        full: false,
        other: true,
        open: true,
      });
    });

    it('holds an automation to the rounds an hour its user chose, from 1 to 60', () => {
      // Arrange
      const clock = new FixedClock(TEST_NOW);
      const limits = new EventRateLimits(clock);
      const fill = (taskId: string, rounds: number) => {
        for (let n = 0; n < rounds; n += 1) limits.noteRound(taskId);
      };
      fill('one', 1);
      fill('three', 3);
      fill('sixty', 59);

      // Act
      const one = limits.roundAllowed('one', 1);
      const threeOpen = limits.roundAllowed('three', 4);
      const threeFull = limits.roundAllowed('three', 3);
      const sixtyOpen = limits.roundAllowed('sixty', 60);
      limits.noteRound('sixty');
      const sixtyFull = limits.roundAllowed('sixty', 60);
      const defaulted = limits.roundAllowed('three');
      const answers = { one, threeOpen, threeFull, sixtyOpen, sixtyFull, defaulted };

      // Assert
      expect(answers).toEqual({
        one: false,
        threeOpen: true,
        threeFull: false,
        sixtyOpen: true,
        sixtyFull: false,
        defaulted: true,
      });
    });

    it('counts a source’s events over ten minutes, and the 601st is the one that floods', () => {
      // Arrange
      const clock = new FixedClock(TEST_NOW);
      const limits = new EventRateLimits(clock);

      // Act
      const counts = Array.from({ length: EVENT_FLOOD_EVENTS + 1 }, () => limits.noteFlood('s1'));
      const other = limits.noteFlood('s2');

      // Assert
      expect({ last: counts.at(-1), before: counts.at(-2), other }).toEqual({
        last: EVENT_FLOOD_EVENTS + 1,
        before: EVENT_FLOOD_EVENTS,
        other: 1,
      });
    });

    it('forgets a flood count once its events are ten minutes old to the millisecond', () => {
      // Arrange
      const clock = new FixedClock(TEST_NOW);
      const limits = new EventRateLimits(clock);
      limits.noteFlood('s1');
      advance(clock, EVENT_FLOOD_WINDOW_MS - 1);
      const kept = limits.noteFlood('s1');
      advance(clock, 1);

      // Act
      const after = limits.noteFlood('s1');

      // Assert
      expect({ kept, after }).toEqual({ kept: 2, after: 2 });
    });

    it('takes the 300th unauthenticated request in a minute, refuses the 301st until the minute is over to the millisecond', () => {
      // Arrange
      const clock = new FixedClock(TEST_NOW);
      const limits = new EventRateLimits(clock);
      const taken = Array.from({ length: 300 }, () => limits.takePreAuth()[1]);

      // Act
      const [, full] = limits.takePreAuth();
      advance(clock, MINUTE_MS - 1);
      const [, almost] = limits.takePreAuth();
      advance(clock, 1);
      const [, open] = limits.takePreAuth();

      // Assert
      expect({ taken: taken.filter(Boolean), full, almost, open }).toEqual({
        taken: [],
        full: new EventTooManyFailure(60),
        almost: new EventTooManyFailure(1),
        open: undefined,
      });
    });

    it('keeps a source’s 61st request out until its first one is a minute old, and a refused request does not extend the wait', () => {
      // Arrange
      const clock = new FixedClock(TEST_NOW);
      const limits = new EventRateLimits(clock);
      for (let n = 0; n < 60; n += 1) limits.takeSource('s1');

      // Act
      for (let n = 0; n < 5; n += 1) {
        advance(clock, 1000);
        limits.takeSource('s1');
      }
      advance(clock, MINUTE_MS - 5000 - 1);
      const [, almost] = limits.takeSource('s1');
      advance(clock, 1);
      const [, open] = limits.takeSource('s1');

      // Assert
      expect({ almost, open }).toEqual({ almost: new EventTooManyFailure(1), open: undefined });
    });

    it('holds an automation at 12 rounds until its first round is an hour old to the millisecond', () => {
      // Arrange
      const clock = new FixedClock(TEST_NOW);
      const limits = new EventRateLimits(clock);
      for (let n = 0; n < 12; n += 1) limits.noteRound('t1');

      // Act
      advance(clock, HOUR_MS - 1);
      const almost = limits.roundAllowed('t1');
      advance(clock, 1);
      const open = limits.roundAllowed('t1');

      // Assert
      expect({ almost, open }).toEqual({ almost: false, open: true });
    });

    it('forgets what it counted for a source or an automation that is gone', () => {
      // Arrange
      const limits = new EventRateLimits(new FixedClock(TEST_NOW));
      for (let n = 0; n < EVENT_SOURCE_PER_MINUTE; n += 1) limits.takeSource('s1');
      for (let n = 0; n < 12; n += 1) limits.noteRound('s1');
      limits.noteFlood('s1');

      // Act
      limits.forget('s1');

      // Assert
      expect([
        limits.takeSource('s1')[1],
        limits.roundAllowed('s1'),
        limits.noteFlood('s1'),
      ]).toEqual([undefined, true, 1]);
    });
  });
});
