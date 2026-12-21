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
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskRunner } from '../../domain/services/task-runner/TaskRunner';
import { STALL_CHECK_MS } from '../../domain/services/turn-watch/TurnWatch';

export const RELEASE_CHECK_MS = 60 * 60 * 1000;

/** What the office does on its own while it runs: repeats, pull requests it follows, people without work, blocked leads, stalled turns. */
@Injectable()
export class OfficeRoutines {
  private timers: ReturnType<typeof setInterval>[] = [];

  constructor(
    private readonly repeats: TaskRepeats,
    private readonly review: ReviewDesk,
    private readonly staff: StaffService,
    private readonly director: FloorDirector,
    private readonly slots: SlotWatch,
    private readonly runner: TaskRunner,
  ) {}

  async start(): Promise<void> {
    // Repeats carry on: one cut off when the office closed runs again soon, one due while it was closed runs at once.
    this.repeats.resume();
    this.every(REPEAT_TICK_MS, () => void this.repeats.runDue());
    // Pull requests the office follows: is their branch in the base yet? Now, and every few minutes after.
    void this.review.follow();
    this.every(FOLLOW_CHECK_MS, () => void this.review.follow());
    // People without work who were not let go when their work ended (while the office was closed, say) leave: now, and every hour.
    await this.staff.releaseFree();
    this.every(RELEASE_CHECK_MS, () => void this.staff.releaseFree());
    // Each floor's director hears of the leads that look blocked: every minute.
    this.every(WATCH_TICK_MS, () => void this.director.watch());
    // How busy the slots are, a sample a minute, for the count the office suggests.
    this.every(SAMPLE_MS, () => this.slots.sample());
    // Turns whose agent went silent mid-way, with nothing running: carried on, every minute.
    this.every(STALL_CHECK_MS, () => void this.runner.carryOnStalled());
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
