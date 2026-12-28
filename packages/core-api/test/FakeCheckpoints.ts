import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { TaskPlace } from '../src/domain/models/TaskPlace';
import { WorkspaceFailure } from '../src/domain/models/WorkspaceFailure';
import type { Checkpoints } from '../src/domain/ports/Checkpoints';

/** Checkpoints a test reads and steers: what was kept, put back and dropped, and what changed since. */
export class FakeCheckpoints implements Checkpoints {
  readonly taken: {
    readonly floorId: string;
    readonly taskId: string;
    readonly folder: string;
    readonly label: string;
  }[] = [];
  readonly restored: {
    readonly floorId: string;
    readonly taskId: string;
    readonly folder: string;
    readonly label: string;
  }[] = [];
  readonly dropped: TaskPlace[] = [];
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

  /** Lets the take held longest go on. */
  releaseOne(): void {
    this.waiting.shift()?.();
  }

  async take(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<void, WorkspaceFailure>> {
    if (this.holding) await new Promise<void>((resume) => this.waiting.push(resume));
    if (this.failing) return Fail(new WorkspaceFailure('git is not available'));
    this.taken.push({ ...place, folder, label });
    return Ok(undefined);
  }

  async changed(
    place: TaskPlace,
    _folder: string,
    label: string,
  ): Promise<Result<readonly string[], WorkspaceFailure>> {
    if (this.failing || !this.kept(place, label))
      return Fail(new WorkspaceFailure('That turn has no checkpoint.'));
    return Ok(this.differing);
  }

  async restore(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<void, WorkspaceFailure>> {
    if (this.failing || !this.kept(place, label))
      return Fail(new WorkspaceFailure('That turn has no checkpoint.'));
    this.restored.push({ ...place, folder, label });
    return Ok(undefined);
  }

  async drop(place: TaskPlace): Promise<void> {
    this.dropped.push(place);
  }

  private kept(place: TaskPlace, label: string): boolean {
    return this.taken.some(
      (each) =>
        each.floorId === place.floorId && each.taskId === place.taskId && each.label === label,
    );
  }
}
