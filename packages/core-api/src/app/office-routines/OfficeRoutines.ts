import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDirector, WATCH_TICK_MS } from '../../domain/services/floor-director/FloorDirector';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FOLLOW_CHECK_MS, ReviewDesk } from '../../domain/services/review-desk/ReviewDesk';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SAMPLE_MS, SlotWatch } from '../../domain/services/slot-watch/SlotWatch';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffService } from '../../domain/services/staff-service/StaffService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { REPEAT_TICK_MS, TaskRepeats } from '../../domain/services/task-repeats/TaskRepeats';

export const RELEASE_CHECK_MS = 60 * 60 * 1000;

/** What the office does on its own while it runs: repeats, pull requests it follows, idle people, blocked leads. */
@Injectable()
export class OfficeRoutines {
  private timers: ReturnType<typeof setInterval>[] = [];

  constructor(
    private readonly repeats: TaskRepeats,
    private readonly review: ReviewDesk,
    private readonly staff: StaffService,
    private readonly director: FloorDirector,
    private readonly slots: SlotWatch,
  ) {}

  async start(): Promise<void> {
    // Repeats carry on: one cut off when the office closed runs again soon, one due while it was closed runs at once.
    this.repeats.resume();
    this.every(REPEAT_TICK_MS, () => void this.repeats.runDue());
    // Pull requests the office follows: is their branch in the base yet? Now, and every few minutes after.
    void this.review.follow();
    this.every(FOLLOW_CHECK_MS, () => void this.review.follow());
    // People without work for longer than their floor allows leave: now, and every hour after.
    await this.staff.releaseIdle();
    this.every(RELEASE_CHECK_MS, () => void this.staff.releaseIdle());
    // Each floor's director hears of the leads that look blocked: every minute.
    this.every(WATCH_TICK_MS, () => void this.director.watch());
    // How busy the slots are, a sample a minute, for the count the office suggests.
    this.every(SAMPLE_MS, () => this.slots.sample());
  }

  stop(): void {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
  }

  private every(milliseconds: number, routine: () => void): void {
    const timer = setInterval(routine, milliseconds);
    timer.unref();
    this.timers.push(timer);
  }
}
