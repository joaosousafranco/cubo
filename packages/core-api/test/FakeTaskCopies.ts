import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { FileContent, TaskArtifact } from '../src/domain/models/Files';
import { type AccessRefusal, FolderAccessFailure } from '../src/domain/models/FolderAccessFailure';
import {
  type AcceptReport,
  type ConflictPick,
  CopyTooLargeFailure,
  type TaskCopy,
} from '../src/domain/models/TaskCopy';
import type { TaskPlace } from '../src/domain/models/TaskPlace';
import { WorkspaceFailure } from '../src/domain/models/WorkspaceFailure';
import type { CopyOptions, TaskCopies } from '../src/domain/ports/TaskCopies';

type Step = 'create' | 'changes' | 'atBase' | 'accept' | 'remove';

/** Task copies that are only remembered, made in `/office/floors/<floorId>/tasks/<taskId>/copy/files`; a test steers what they report. */
export class FakeTaskCopies implements TaskCopies {
  readonly made: TaskCopy[] = [];
  readonly removed: TaskCopy[] = [];
  readonly accepted: {
    readonly copy: TaskCopy;
    readonly picks: Readonly<Record<string, ConflictPick>>;
  }[] = [];
  /** What every copy changed since its base. */
  changed: readonly TaskArtifact[] = [];
  /** Files as every copy's base had them. */
  base: Readonly<Record<string, FileContent>> = {};
  /** What accepting reports. */
  report: AcceptReport = { conflicts: [], locked: [], written: 1 };
  /** Folders too large to copy. */
  tooLarge = false;
  /** Paths inside every folder the office may not read: a copy fails on them, or leaves them out when asked. */
  refused: readonly string[] = [];
  /** The options of each copy asked for. */
  readonly asked: CopyOptions[] = [];
  private failing: { readonly step: Step; readonly message: string } | undefined;

  failOn(step: Step, message: string): void {
    this.failing = { step, message };
  }

  async create(
    place: TaskPlace,
    source: string,
    options: CopyOptions = {},
  ): Promise<Result<TaskCopy, WorkspaceFailure | CopyTooLargeFailure | FolderAccessFailure>> {
    this.asked.push(options);
    if (this.tooLarge) return Fail(new CopyTooLargeFailure(60_000, 3_000_000_000));
    const failure = this.failure('create');
    if (failure) return Fail(failure);
    const refusals: AccessRefusal[] = this.refused.map((path) => ({
      path,
      at: `${source}/${path}`,
      operation: 'read',
      code: 'EACCES',
    }));
    if (refusals.length > 0 && !options.leaveOut)
      return Fail(new FolderAccessFailure(source, refusals, 'linux'));
    const leftOut = refusals.length > 0 ? { leftOut: this.refused } : {};
    const copy = {
      taskId: place.taskId,
      source,
      path: `/office/floors/${place.floorId}/tasks/${place.taskId}/copy/files`,
      ...leftOut,
    };
    this.made.push(copy);
    return Ok(copy);
  }

  async changes(_copy: TaskCopy): Promise<Result<readonly TaskArtifact[], WorkspaceFailure>> {
    const failure = this.failure('changes');
    return failure ? Fail(failure) : Ok(this.changed);
  }

  async atBase(
    _copy: TaskCopy,
    path: string,
  ): Promise<Result<FileContent | undefined, WorkspaceFailure>> {
    const failure = this.failure('atBase');
    return failure ? Fail(failure) : Ok(this.base[path]);
  }

  async accept(
    copy: TaskCopy,
    picks: Readonly<Record<string, ConflictPick>>,
  ): Promise<Result<AcceptReport, WorkspaceFailure>> {
    const failure = this.failure('accept');
    if (failure) return Fail(failure);
    this.accepted.push({ copy, picks });
    return Ok(this.report);
  }

  async remove(copy: TaskCopy): Promise<Result<void, WorkspaceFailure>> {
    const failure = this.failure('remove');
    if (failure) return Fail(failure);
    this.removed.push(copy);
    return Ok(undefined);
  }

  private failure(step: Step): WorkspaceFailure | undefined {
    return this.failing?.step === step ? new WorkspaceFailure(this.failing.message) : undefined;
  }
}
