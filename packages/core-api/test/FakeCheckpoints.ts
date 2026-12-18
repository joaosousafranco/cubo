import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { WorkspaceFailure } from '../src/domain/models/WorkspaceFailure';
import type { Checkpoints } from '../src/domain/ports/Checkpoints';

/** Checkpoints a test reads and steers: what was kept, put back and dropped, and what changed since. */
export class FakeCheckpoints implements Checkpoints {
  readonly taken: { readonly taskId: string; readonly folder: string; readonly label: string }[] =
    [];
  readonly restored: {
    readonly taskId: string;
    readonly folder: string;
    readonly label: string;
  }[] = [];
  readonly dropped: string[] = [];
  /** The files that differ from any checkpoint. */
  differing: readonly string[] = [];
  /** Makes the next calls fail. */
  failing = false;
  /** Makes the next takes wait until `release` runs. */
  holding = false;
  private waiting: (() => void)[] = [];

  /** Lets the takes held so far go on. */
  release(): void {
    for (const resume of this.waiting.splice(0)) resume();
  }

  async take(
    taskId: string,
    folder: string,
    label: string,
  ): Promise<Result<void, WorkspaceFailure>> {
    if (this.holding) await new Promise<void>((resume) => this.waiting.push(resume));
    if (this.failing) return Fail(new WorkspaceFailure('git is not available'));
    this.taken.push({ taskId, folder, label });
    return Ok(undefined);
  }

  async changed(
    taskId: string,
    _folder: string,
    label: string,
  ): Promise<Result<readonly string[], WorkspaceFailure>> {
    if (this.failing || !this.kept(taskId, label))
      return Fail(new WorkspaceFailure('That turn has no checkpoint.'));
    return Ok(this.differing);
  }

  async restore(
    taskId: string,
    folder: string,
    label: string,
  ): Promise<Result<void, WorkspaceFailure>> {
    if (this.failing || !this.kept(taskId, label))
      return Fail(new WorkspaceFailure('That turn has no checkpoint.'));
    this.restored.push({ taskId, folder, label });
    return Ok(undefined);
  }

  async drop(taskId: string): Promise<void> {
    this.dropped.push(taskId);
  }

  private kept(taskId: string, label: string): boolean {
    return this.taken.some((each) => each.taskId === taskId && each.label === label);
  }
}
