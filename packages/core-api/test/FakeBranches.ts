import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { WorkspaceFailure } from '../src/domain/models/WorkspaceFailure';
import type { Branches } from '../src/domain/ports/Branches';

/** Branches that remember what was asked: a merge fails while `mergeFails` holds a message; `reached` lists merged ones. */
export class FakeBranches implements Branches {
  readonly calls: string[] = [];
  readonly reached = new Set<string>();
  mergeFails: string | undefined;

  async merge(
    repository: string,
    branch: string,
    base: string | undefined,
  ): Promise<Result<void, WorkspaceFailure>> {
    this.calls.push(`merge ${repository} ${branch} ${base ?? '-'}`);
    return this.mergeFails ? Fail(new WorkspaceFailure(this.mergeFails)) : Ok(undefined);
  }

  async merged(repository: string, branch: string, base: string | undefined): Promise<boolean> {
    this.calls.push(`merged ${repository} ${branch} ${base ?? '-'}`);
    return this.reached.has(branch);
  }

  async remove(repository: string, branch: string): Promise<Result<void, WorkspaceFailure>> {
    this.calls.push(`remove ${repository} ${branch}`);
    return Ok(undefined);
  }
}
