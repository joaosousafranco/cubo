import type { ConflictPick } from '@cubo/contract/kernel/Review';
import { Injectable } from '@nestjs/common';
import type { TaskArtifact } from './Files';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { LineMerge } from './LineMerge';
import type { AcceptPlan, Hashes, MergeOutcome, MergeSide } from './TaskCopy';

/** What a task changed in its copy of a floor, and how it is merged back. */
@Injectable()
export class TaskCopyMerge {
  constructor(private readonly lineMerge: LineMerge) {}

  /** Whether a path is one of the paths left out of a copy, or inside one; "" leaves out the whole folder. */
  isLeftOut(path: string, leftOut: readonly string[]): boolean {
    return leftOut.some((each) => each === '' || path === each || path.startsWith(`${each}/`));
  }

  /** What the task changed of its base, by path, in path order; nothing at a path left out of its copy. */
  changesOf(base: Hashes, now: Hashes, leftOut: readonly string[] = []): TaskArtifact[] {
    const paths = [...new Set([...Object.keys(base), ...Object.keys(now)])]
      .filter((path) => !this.isLeftOut(path, leftOut))
      .sort();
    return paths.flatMap((path): TaskArtifact[] => {
      const before = base[path];
      const after = now[path];
      if (before === after) return [];
      if (before === undefined) return [{ path, change: 'new' }];
      return [{ path, change: after === undefined ? 'deleted' : 'changed' }];
    });
  }

  /**
   * How the task's changes go back to the floor: a file the floor still has as the base had it takes the task's version; a
   * file both changed must be merged; a file the floor already has as the task left it needs nothing.
   */
  planAccept(base: Hashes, copy: Hashes, floor: Hashes): AcceptPlan {
    const take: string[] = [];
    const merge: string[] = [];
    for (const { path } of this.changesOf(base, copy)) {
      if (floor[path] === copy[path]) continue;
      if (floor[path] === base[path]) take.push(path);
      else merge.push(path);
    }
    return { take, merge };
  }

  /**
   * A file both the task and the floor changed: the user's pick when there is one; else merged line by line, which needs all
   * three sides as text (a file both sides added merges from an empty base); a deletion against a change is a conflict.
   */
  mergeFile(
    sides: { readonly base: MergeSide; readonly floor: MergeSide; readonly copy: MergeSide },
    pick: ConflictPick | undefined,
  ): MergeOutcome {
    if (pick) return { kind: pick === 'task' ? 'take' : 'keep' };
    const { base, floor, copy } = sides;
    if (floor === undefined || copy === undefined) return { kind: 'conflict', conflict: 'deleted' };
    if (base === null || floor === null || copy === null)
      return { kind: 'conflict', conflict: 'whole' };
    const merged = this.lineMerge.mergeLines(base ?? '', floor, copy);
    return merged === undefined
      ? { kind: 'conflict', conflict: 'lines' }
      : { kind: 'write', text: merged };
  }
}
