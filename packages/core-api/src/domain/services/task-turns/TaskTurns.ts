import { forwardRef, Inject, Injectable } from '@nestjs/common';

import type { Task } from '../../models/Task';
import { PlaybookRunner } from '../playbook-runner/PlaybookRunner';
import { ReviewDesk } from '../review-desk/ReviewDesk';
import { TaskStaffing } from '../task-staffing/TaskStaffing';
import { TeamworkService } from '../teamwork-service/TeamworkService';
import { TemporaryStaff } from '../temporary-staff/TemporaryStaff';
import { TurnReader } from '../turn-reader/TurnReader';

/**
 * What the office does around a task's turns: finds a person for a task that waited in the queue for the first free one of
 * its type, and, when a turn ends, lets the work move on (a sub-task reports back, a playbook's gate is checked, a packet is
 * made) and reads the reply.
 */
@Injectable()
export class TaskTurns {
  /** The ends of turns being read: the office waits for them before it stops. */
  private readonly readings = new Set<Promise<void>>();

  constructor(
    @Inject(forwardRef(() => TaskStaffing)) private readonly staffing: TaskStaffing,
    @Inject(forwardRef(() => TeamworkService)) private readonly teamwork: TeamworkService,
    @Inject(forwardRef(() => PlaybookRunner)) private readonly playbooks: PlaybookRunner,
    @Inject(forwardRef(() => ReviewDesk)) private readonly review: ReviewDesk,
    @Inject(forwardRef(() => TurnReader)) private readonly reader: TurnReader,
    @Inject(forwardRef(() => TemporaryStaff)) private readonly temporaryStaff: TemporaryStaff,
  ) {}

  /** A task that waited for the first free person of its type gets one; whether it did. */
  staffWaiting(task: Task): Promise<boolean> {
    return this.staffing.staffWaiting(task);
  }

  /**
   * A turn ended with the task idle: its colleagues, its playbook and the review desk hear of it, in that order; then its
   * reply is read. Only once the reply was read may the task finish on its own (a task whose person asks the user something
   * does not), and temporary staff whose task closed leave.
   */
  async turnEnded(task: Task): Promise<void> {
    await this.teamwork.turnEnded(task);
    await this.playbooks.turnEnded(task);
    await this.review.turnEnded(task);
    const reading = this.reader
      .read(task)
      .then(async () => {
        await this.review.finishOnItsOwn(task);
        await this.temporaryStaff.sweep();
      })
      .finally(() => this.readings.delete(reading));
    this.readings.add(reading);
  }

  /**
   * A turn that ended before the office went down, with its packet not yet made: the review desk makes it now, so the task
   * does not stay finishing for good, and its reply is read before it may finish on its own, as at the end of any turn.
   * Its colleagues and its playbook are not told again.
   */
  async endedBeforeRestart(task: Task): Promise<void> {
    await this.review.turnEnded(task);
    await this.reader.read(task);
    await this.review.finishOnItsOwn(task);
  }

  /** Waits for the turns still being read, and for what follows their reading, to end. */
  async settle(): Promise<void> {
    await Promise.all([...this.readings]);
  }
}
