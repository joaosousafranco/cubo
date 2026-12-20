import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { MergeConflictFailure } from '../src/domain/models/MergeConflictFailure';
import { WorkspaceFailure } from '../src/domain/models/WorkspaceFailure';
import type { Branches, MergeOutcome } from '../src/domain/ports/Branches';

/** Branches that remember what was asked: a merge fails while `mergeFails` holds a message; `reached` lists merged ones. */
export class FakeBranches implements Branches {
  readonly calls: string[] = [];
  readonly reached = new Set<string>();
  mergeFails: string | undefined;
  /** Set while a merge conflicts with its base in these files. */
  conflicts: readonly string[] | undefined;
  /** Set while a merge finds the branch already in its base: merged by hand, with commits since it started. */
  alreadyIn = false;
  /** The files nobody committed, by checkout. */
  readonly dirty = new Map<string, readonly string[]>();
  /** Reading what nobody committed fails while this holds a message. */
  uncommittedFails: string | undefined;
  /** Committing fails while this holds a message. */
  commitFails: string | undefined;

  async merge(
    repository: string,
    branch: string,
    base: string | undefined,
    start?: string,
  ): Promise<Result<MergeOutcome, WorkspaceFailure | MergeConflictFailure>> {
    this.calls.push(`merge ${repository} ${branch} ${base ?? '-'}${start ? ` from ${start}` : ''}`);
    if (this.mergeFails) return Fail(new WorkspaceFailure(this.mergeFails));
    if (this.conflicts) return Fail(new MergeConflictFailure(base ?? 'main', this.conflicts));
    return Ok({ into: base ?? 'main', already: this.alreadyIn });
  }

  async merged(repository: string, branch: string, base: string | undefined): Promise<boolean> {
    this.calls.push(`merged ${repository} ${branch} ${base ?? '-'}`);
    return this.reached.has(branch);
  }

  async uncommitted(folder: string): Promise<Result<readonly string[], WorkspaceFailure>> {
    if (this.uncommittedFails) return Fail(new WorkspaceFailure(this.uncommittedFails));
    return Ok(this.dirty.get(folder) ?? []);
  }

  async commitAll(folder: string, message: string): Promise<Result<void, WorkspaceFailure>> {
    this.calls.push(`commit ${folder} ${message}`);
    if (this.commitFails) return Fail(new WorkspaceFailure(this.commitFails));
    this.dirty.delete(folder);
    return Ok(undefined);
  }

  async remove(repository: string, branch: string): Promise<Result<void, WorkspaceFailure>> {
    this.calls.push(`remove ${repository} ${branch}`);
    return Ok(undefined);
  }
}
