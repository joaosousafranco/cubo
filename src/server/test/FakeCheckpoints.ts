import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { WorkspaceFailure } from '../domain/models/workspace/WorkspaceFailure';
import type { Checkpoints } from '../domain/ports/Checkpoints';

/** Checkpoints a test reads and steers: what was kept, put back and dropped, and what changed since. */
export class FakeCheckpoints implements Checkpoints {
  readonly taken: { readonly taskId: string; readonly folder: string; readonly label: string }[] = [];
  readonly restored: { readonly taskId: string; readonly folder: string; readonly label: string }[] = [];
  readonly dropped: string[] = [];
  /** The files that differ from any checkpoint. */
  differing: readonly string[] = [];
  /** Makes the next calls fail. */
  failing = false;

  async take(taskId: string, folder: string, label: string): Promise<Result<void, WorkspaceFailure>> {
    if (this.failing) return Fail(new WorkspaceFailure('git is not available'));
    this.taken.push({ taskId, folder, label });
    return Ok(undefined);
  }

  async changed(taskId: string, _folder: string, label: string): Promise<Result<readonly string[], WorkspaceFailure>> {
    if (this.failing || !this.kept(taskId, label)) return Fail(new WorkspaceFailure('That turn has no checkpoint.'));
    return Ok(this.differing);
  }

  async restore(taskId: string, folder: string, label: string): Promise<Result<void, WorkspaceFailure>> {
    if (this.failing || !this.kept(taskId, label)) return Fail(new WorkspaceFailure('That turn has no checkpoint.'));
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
