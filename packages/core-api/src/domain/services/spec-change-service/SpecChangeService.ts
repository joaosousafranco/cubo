import {
  type DeltaPick,
  NOTICE_REQUIREMENTS_MAX,
  type SpecChangeView,
} from '@cubo/contract/kernel/Spec';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeRepository } from '../../../repositories/spec-change-repository/SpecChangeRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IntendedChanges, type MarkInput } from '../../models/IntendedChanges';
import { InvalidSpecChangeFailure } from '../../models/InvalidSpecChangeFailure';
import type { InvalidSpecFailure } from '../../models/InvalidSpecFailure';
import type { DeltaInput, SpecApplied, SpecChange } from '../../models/SpecChange';
import { SpecPicksNeededFailure } from '../../models/SpecPicksNeededFailure';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecService } from '../spec-service/SpecService';

type Saved<F extends Failure> = Result<SpecChange, F | StorageFailure>;

const settled = (): void => undefined;

/**
 * Each top-level task's intended change to its floor's spec, and what checks found of its scenarios. They live in the
 * floor's data, one record per task by its id, until the change is applied or discarded.
 */
@Injectable()
export class SpecChangeService {
  private readonly changes = new Map<string, SpecChange>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly repository: SpecChangeRepository,
    private readonly spec: SpecService,
    private readonly intended: IntendedChanges,
    private readonly ids: IdGenerator,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [changes, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const change of changes) this.changes.set(change.id, change);
    return Ok(undefined);
  }

  /** Every intended change as the windows show it, with the deltas the floor's spec moved past since. */
  views(): SpecChangeView[] {
    return [...this.changes.values()].map(({ id, createdAt: _created, ...change }) => ({
      taskId: id,
      ...change,
      outdated: this.intended.outdated(change.deltas, this.spec.kept(change.floorId)),
    }));
  }

  /** The intended change of a top-level task, if it has one. */
  of(taskId: string): SpecChange | undefined {
    return this.changes.get(taskId);
  }

  /**
   * A top-level task's lead says what the task will change in the floor's spec. A change given again replaces the one
   * before: the marks of scenarios it still has stay, the picks go, and after an approved plan it says it changed.
   */
  intend(
    task: Task,
    inputs: readonly DeltaInput[],
  ): Promise<Saved<InvalidSpecChangeFailure | InvalidSpecFailure>> {
    return this.serial(() => this.intendNow(task, inputs));
  }

  private async intendNow(
    task: Task,
    inputs: readonly DeltaInput[],
  ): Promise<Saved<InvalidSpecChangeFailure | InvalidSpecFailure>> {
    if (!this.topLevel(task)) {
      return Fail(
        new InvalidSpecChangeFailure(
          "Only a top-level task records an intended change to the floor's spec.",
        ),
      );
    }
    const previous = this.changes.get(task.id);
    const [deltas, invalid] = this.intended.read(
      inputs,
      this.spec.kept(task.floorId),
      previous ? this.intended.scenarios(previous.deltas) : [],
      { delta: () => this.ids.newId('dlt'), scenario: () => this.ids.newId('scn') },
    );
    if (invalid) return Fail(invalid);
    const now = this.clock.now();
    return this.save({
      id: task.id,
      floorId: task.floorId,
      deltas,
      marks: previous ? this.intended.keptMarks(previous.marks, previous.deltas, deltas) : [],
      ...(previous?.approvedAt
        ? { approvedAt: previous.approvedAt, changedAfterApproval: true }
        : {}),
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    });
  }

  /** A check of one scenario of a top-level task's intended change; it replaces that scenario's mark. */
  verify(rootTaskId: string, mark: MarkInput): Promise<Saved<InvalidSpecChangeFailure>> {
    return this.serial(() => this.verifyNow(rootTaskId, mark));
  }

  private async verifyNow(
    rootTaskId: string,
    mark: MarkInput,
  ): Promise<Saved<InvalidSpecChangeFailure>> {
    const change = this.changes.get(rootTaskId);
    if (!change) {
      return Fail(
        new InvalidSpecChangeFailure(`Task ${rootTaskId} has no intended change to check.`),
      );
    }
    const [read, invalid] = this.intended.readMark(change.deltas, mark);
    if (invalid) return Fail(invalid);
    const now = this.clock.now();
    return this.save({
      ...change,
      marks: this.intended.withMark(change.marks, { ...read, at: now }),
      updatedAt: now,
    });
  }

  /** A top-level task's plan was approved: its change (an empty one when it has none yet) is approved as it is now. */
  approved(task: Task): Promise<void> {
    return this.serial(async () => {
      if (!this.topLevel(task)) return;
      const now = this.clock.now();
      const { changedAfterApproval: _changed, ...change } = this.changes.get(task.id) ?? {
        id: task.id,
        floorId: task.floorId,
        deltas: [],
        marks: [],
        createdAt: now,
      };
      await this.save({ ...change, approvedAt: now, updatedAt: now });
    });
  }

  /**
   * A task whose change will never be applied: its record goes. It leaves memory even when its file cannot be written,
   * so it is never applied while the office runs.
   */
  discard(taskId: string): Promise<void> {
    return this.serial(async () => {
      if (!this.changes.has(taskId)) return;
      this.changes.delete(taskId);
      await this.repository.remove(taskId);
      this.events.publish({ type: 'office.changed' });
    });
  }

  /**
   * What you picked for the deltas of a task's change, kept with those picked before; a pick for a delta the change
   * does not have is left out. While a delta the floor's spec moved past has no pick, the change cannot ship. The picks
   * stay in memory even when the file cannot be written: the work they ship with goes on.
   */
  pick(
    taskId: string,
    picks: Readonly<Record<string, DeltaPick>>,
  ): Promise<Result<void, SpecPicksNeededFailure>> {
    return this.serial(async () => {
      const change = this.changes.get(taskId);
      if (!change) return Ok(undefined);
      const given: Record<string, DeltaPick> = {};
      for (const delta of change.deltas) {
        const pick = picks[delta.id];
        if (pick) given[delta.id] = pick;
      }
      const all = { ...change.picks, ...given };
      const unpicked = this.intended
        .outdated(change.deltas, this.spec.kept(change.floorId))
        .filter((id) => !all[id]);
      if (unpicked.length > 0) return Fail(new SpecPicksNeededFailure(taskId, unpicked.length));
      if (Object.keys(given).length === 0) return Ok(undefined);
      const picked = { ...change, picks: all, updatedAt: this.clock.now() };
      this.changes.set(taskId, picked);
      await this.repository.save(picked);
      this.events.publish({ type: 'office.changed' });
      return Ok(undefined);
    });
  }

  /**
   * Accepted work writes its task's change into the floor's spec, once: the record goes first, so a second call finds
   * none. A record left from before for a task that ended without delivering (closed by hand and not followed, kept or
   * dropped) is discarded, never applied. With `notify`, the user is told what was written and what was skipped.
   */
  apply(task: Task, notify: boolean): Promise<SpecApplied | undefined> {
    return this.serial(async () => {
      const change = this.changes.get(task.id);
      if (!change) return undefined;
      this.changes.delete(task.id);
      await this.repository.remove(task.id);
      this.events.publish({ type: 'office.changed' });
      if (task.outcome || (task.status === 'closed' && !task.following)) return undefined;
      const [applied, failure] = await this.spec.applyChange(change.floorId, change, {
        kind: 'task',
        taskId: task.id,
        title: task.title,
      });
      if (failure) return undefined;
      if (notify && applied.applied.length + applied.skipped.length > 0) this.tell(task, applied);
      return applied;
    });
  }

  /** A floor that closed: its changes leave memory (their file goes with the floor's data folder). */
  removeFloor(floorId: string): Promise<void> {
    return this.serial(async () => {
      for (const change of [...this.changes.values()]) {
        if (change.floorId === floorId) this.changes.delete(change.id);
      }
    });
  }

  /** The notice of what was written, naming at most {@link NOTICE_REQUIREMENTS_MAX} requirements in each list. */
  private tell(task: Task, { applied, skipped }: SpecApplied): void {
    const named = {
      applied: applied.slice(0, NOTICE_REQUIREMENTS_MAX),
      skipped: skipped.slice(0, NOTICE_REQUIREMENTS_MAX),
    };
    this.events.publish({
      type: 'notice',
      notice: {
        kind: 'specApplied',
        taskId: task.id,
        title: task.title,
        floorId: task.floorId,
        ...(task.staffId ? { staffId: task.staffId } : {}),
        ...named,
        more: applied.length + skipped.length - named.applied.length - named.skipped.length,
      },
    });
  }

  private topLevel(task: Task): boolean {
    return !task.parentTaskId && !task.desk;
  }

  /** One change at a time: each reads what the one before it left, so none is lost or brought back. */
  private serial<T>(change: () => Promise<T>): Promise<T> {
    const run = this.queue.then(change);
    // The next change waits for this one however it ends.
    this.queue = run.then(settled, settled);
    return run;
  }

  private async save<F extends Failure>(change: SpecChange): Promise<Saved<F>> {
    const [, failure] = await this.repository.save(change);
    if (failure) return Fail(failure);
    this.changes.set(change.id, change);
    this.events.publish({ type: 'office.changed' });
    return Ok(change);
  }
}
