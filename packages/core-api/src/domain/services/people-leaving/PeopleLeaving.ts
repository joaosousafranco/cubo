import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { Floor } from '../../models/Floor';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Staffing } from '../../models/Staffing';
import type { StaffMember } from '../../models/StaffMember';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffReservations } from '../staff-reservations/StaffReservations';
import { StaffService } from '../staff-service/StaffService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

/**
 * People leave the floor once nothing holds them: no open task of theirs (a stopped one still holds them), no task they
 * help on still open, and no queued work on their floor waiting for their type. The floor's lead keeps the head desk, and
 * someone the user hired by hand who never had a task stays until fired. It runs when work ends (a task closes or stops,
 * a lead lets a helper go, a playbook hands a task on) and when the office starts.
 */
@Injectable()
export class PeopleLeaving {
  /** Sweeps run one after the other, so two that meet never see the same person leave. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly floors: FloorsRepository,
    private readonly staff: StaffRepository,
    private readonly journal: TaskJournal,
    @Inject(forwardRef(() => StaffService)) private readonly staffService: StaffService,
    private readonly staffing: Staffing,
    private readonly events: OfficeEvents,
    private readonly reservations: StaffReservations,
  ) {}

  /**
   * Lets go of everyone on the floor (or on every floor) whom nothing holds, and names them in one notice. `worked`: people
   * who had work the journal no longer shows as theirs, as the person whose task a playbook just handed on. The ids of
   * those who left.
   */
  sweep(
    floorId?: string,
    worked: readonly string[] = [],
  ): Promise<Result<readonly string[], StorageFailure>> {
    const swept = this.queue.then(() => this.letGo(floorId, worked));
    // A sweep that breaks rejects for its own caller, who hears of it; the queue goes on, so the next sweep still runs.
    this.queue = swept.catch(() => undefined);
    return swept;
  }

  private async letGo(
    floorId: string | undefined,
    worked: readonly string[],
  ): Promise<Result<readonly string[], StorageFailure>> {
    const [floors, floorsFailure] = await this.floors.list();
    if (floorsFailure) return Fail(floorsFailure);
    const [everyone, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    const tasks = this.journal.all();
    const going = everyone.filter(
      (member) =>
        (floorId === undefined || member.floorId === floorId) &&
        this.free(
          member,
          floors.find((f) => f.id === member.floorId),
          tasks,
          worked,
        ),
    );
    const left: StaffMember[] = [];
    for (const member of going) {
      const [gone, failure] = await this.staffService.leave(member, (floor) =>
        this.free(member, floor, this.journal.all(), worked),
      );
      if (failure) {
        this.tell(left);
        return Fail(failure);
      }
      if (gone) left.push(member);
    }
    this.tell(left);
    return Ok(left.map((member) => member.id));
  }

  /** Whether nothing holds the person: `floor` is theirs, as last read; a task on its way to them holds them too. */
  private free(
    member: StaffMember,
    floor: Floor | undefined,
    tasks: readonly Task[],
    worked: readonly string[],
  ): boolean {
    return (
      floor !== undefined &&
      floor.lead?.staffId !== member.id &&
      !this.reservations.isReserved(member.id) &&
      this.staffing.withoutWorkSince(member, tasks) !== undefined &&
      this.hadWork(member, tasks, worked) &&
      !this.fitsQueuedWork(member, tasks)
    );
  }

  /** Hired for a task by the office, or given one since: a hire by hand who never had a task is the user's choice to keep. */
  private hadWork(member: StaffMember, tasks: readonly Task[], worked: readonly string[]): boolean {
    return (
      member.autoHired ||
      worked.includes(member.id) ||
      tasks.some((task) => task.staffId === member.id)
    );
  }

  /** Queued work on the person's floor, waiting for the first free person of their type: they stay to take it. */
  private fitsQueuedWork(member: StaffMember, tasks: readonly Task[]): boolean {
    return tasks.some(
      (task) =>
        task.status === 'queued' &&
        !task.staffId &&
        task.floorId === member.floorId &&
        task.agentTypeId === member.agentTypeId,
    );
  }

  private tell(left: readonly StaffMember[]): void {
    const [first, ...others] = left.map((member) => member.name);
    if (first === undefined) return;
    this.events.publish({ type: 'notice', notice: { kind: 'left', names: [first, ...others] } });
  }
}
