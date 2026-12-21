import { mock } from '@jsfsi-core/ts-crossplatform';
import type { FloorDirector } from '../../domain/services/floor-director/FloorDirector';
import { WATCH_TICK_MS } from '../../domain/services/floor-director/FloorDirector';
import type { ReviewDesk } from '../../domain/services/review-desk/ReviewDesk';
import { FOLLOW_CHECK_MS } from '../../domain/services/review-desk/ReviewDesk';
import type { SlotWatch } from '../../domain/services/slot-watch/SlotWatch';
import { SAMPLE_MS } from '../../domain/services/slot-watch/SlotWatch';
import type { TaskRepeats } from '../../domain/services/task-repeats/TaskRepeats';
import { REPEAT_TICK_MS } from '../../domain/services/task-repeats/TaskRepeats';
import type { TaskRunner } from '../../domain/services/task-runner/TaskRunner';
import { STALL_CHECK_MS } from '../../domain/services/turn-watch/TurnWatch';
import { OfficeRoutines } from './OfficeRoutines';

const HOUR_MS = 60 * 60 * 1000;

function routines() {
  const repeats = mock<TaskRepeats>({ resume: vi.fn(), runDue: vi.fn(async () => 0) });
  const review = mock<ReviewDesk>({ follow: vi.fn(async () => undefined) });
  const director = mock<FloorDirector>({ watch: vi.fn(async () => undefined) });
  const slots = mock<SlotWatch>({ sample: vi.fn() });
  const runner = mock<TaskRunner>({ carryOnStalled: vi.fn(async () => undefined) });
  return {
    office: new OfficeRoutines(repeats, review, director, slots, runner),
    runner,
    repeats,
    review,
    director,
    slots,
  };
}

describe('OfficeRoutines', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('happy path', () => {
    it('resumes repeats and follows pull requests at once', async () => {
      // Arrange
      const { office, repeats, review } = routines();

      // Act
      await office.start();

      // Assert
      expect(repeats.resume).toHaveBeenCalledOnce();
      expect(review.follow).toHaveBeenCalledOnce();
    });

    it('runs each routine at its own pace, with no hourly check that lets people go', async () => {
      // Arrange
      const { office, repeats, review, director, slots, runner } = routines();
      await office.start();

      // Act
      await vi.advanceTimersByTimeAsync(HOUR_MS);

      // Assert
      expect(repeats.runDue).toHaveBeenCalledTimes(HOUR_MS / REPEAT_TICK_MS);
      expect(review.follow).toHaveBeenCalledTimes(1 + HOUR_MS / FOLLOW_CHECK_MS);
      expect(director.watch).toHaveBeenCalledTimes(HOUR_MS / WATCH_TICK_MS);
      expect(slots.sample).toHaveBeenCalledTimes(HOUR_MS / SAMPLE_MS);
      expect(runner.carryOnStalled).toHaveBeenCalledTimes(HOUR_MS / STALL_CHECK_MS);
      expect(vi.getTimerCount()).toBe(5);
    });

    it('runs nothing more once stopped', async () => {
      // Arrange
      const { office, director } = routines();
      await office.start();

      // Act
      office.stop();
      await vi.advanceTimersByTimeAsync(HOUR_MS);

      // Assert
      expect(director.watch).not.toHaveBeenCalled();
    });
  });
});
