import { mock, Ok } from '@jsfsi-core/ts-crossplatform';
import type { FloorDirector } from '../../domain/services/floor-director/FloorDirector';
import { WATCH_TICK_MS } from '../../domain/services/floor-director/FloorDirector';
import type { ReviewDesk } from '../../domain/services/review-desk/ReviewDesk';
import { FOLLOW_CHECK_MS } from '../../domain/services/review-desk/ReviewDesk';
import type { SlotWatch } from '../../domain/services/slot-watch/SlotWatch';
import { SAMPLE_MS } from '../../domain/services/slot-watch/SlotWatch';
import type { StaffService } from '../../domain/services/staff-service/StaffService';
import type { TaskRepeats } from '../../domain/services/task-repeats/TaskRepeats';
import { REPEAT_TICK_MS } from '../../domain/services/task-repeats/TaskRepeats';
import type { TaskRunner } from '../../domain/services/task-runner/TaskRunner';
import { STALL_CHECK_MS } from '../../domain/services/turn-watch/TurnWatch';
import { OfficeRoutines, RELEASE_CHECK_MS } from './OfficeRoutines';

function routines() {
  const repeats = mock<TaskRepeats>({ resume: vi.fn(), runDue: vi.fn(async () => 0) });
  const review = mock<ReviewDesk>({ follow: vi.fn(async () => undefined) });
  const staff = mock<StaffService>({ releaseFree: vi.fn(async () => Ok([])) });
  const director = mock<FloorDirector>({ watch: vi.fn(async () => undefined) });
  const slots = mock<SlotWatch>({ sample: vi.fn() });
  const runner = mock<TaskRunner>({ carryOnStalled: vi.fn(async () => undefined) });
  return {
    office: new OfficeRoutines(repeats, review, staff, director, slots, runner),
    runner,
    repeats,
    review,
    staff,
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
    it('resumes repeats, follows pull requests and releases idle people at once', async () => {
      // Arrange
      const { office, repeats, review, staff } = routines();

      // Act
      await office.start();

      // Assert
      expect(repeats.resume).toHaveBeenCalledOnce();
      expect(review.follow).toHaveBeenCalledOnce();
      expect(staff.releaseFree).toHaveBeenCalledOnce();
    });

    it('runs each routine at its own pace', async () => {
      // Arrange
      const { office, repeats, review, staff, director, slots, runner } = routines();
      await office.start();

      // Act
      await vi.advanceTimersByTimeAsync(RELEASE_CHECK_MS);

      // Assert
      expect(repeats.runDue).toHaveBeenCalledTimes(RELEASE_CHECK_MS / REPEAT_TICK_MS);
      expect(review.follow).toHaveBeenCalledTimes(1 + RELEASE_CHECK_MS / FOLLOW_CHECK_MS);
      expect(staff.releaseFree).toHaveBeenCalledTimes(2);
      expect(director.watch).toHaveBeenCalledTimes(RELEASE_CHECK_MS / WATCH_TICK_MS);
      expect(slots.sample).toHaveBeenCalledTimes(RELEASE_CHECK_MS / SAMPLE_MS);
      expect(runner.carryOnStalled).toHaveBeenCalledTimes(RELEASE_CHECK_MS / STALL_CHECK_MS);
    });

    it('runs nothing more once stopped', async () => {
      // Arrange
      const { office, director } = routines();
      await office.start();

      // Act
      office.stop();
      await vi.advanceTimersByTimeAsync(RELEASE_CHECK_MS);

      // Assert
      expect(director.watch).not.toHaveBeenCalled();
    });
  });
});
