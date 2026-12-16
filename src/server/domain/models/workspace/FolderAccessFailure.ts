import { Failure } from '@jsfsi-core/ts-crossplatform';

import type { AccessNeed, AccessOperation, AccessSystem } from '#shared/kernel/FolderAccess';

/** A path the operating system would not let the office read, list, write or create. */
export type AccessRefusal = {
  /** Where it is inside the folder, with "/" between folders; empty for the folder itself. */
  readonly path: string;
  /** Where it is on disk. */
  readonly at: string;
  readonly operation: AccessOperation;
  /** The system's error code: EACCES or EPERM. */
  readonly code: string;
};

/** The error codes of a path the person's account may not use, rather than one that is broken or busy. */
const REFUSED = new Set(['EACCES', 'EPERM']);

/** Whether a file system error code says the account may not use the path. */
export function isAccessRefused(code: string): boolean {
  return REFUSED.has(code);
}

/**
 * The office may not use some paths of a folder it prepares for a task: each refusal, once, and the system it runs on;
 * `need` says when it had to write there, with its own fix.
 */
export class FolderAccessFailure extends Failure {
  constructor(
    public readonly folder: string,
    public readonly refusals: readonly AccessRefusal[],
    public readonly system: AccessSystem,
    public readonly need: AccessNeed = {},
  ) {
    super();
  }

  get message(): string {
    return `Cubo may not use ${this.refusals.length} path(s) in ${this.folder}: ${this.refusals.map((each) => each.at).join(', ')}`;
  }
}

/** The person chose not to go on with a task whose folder the office may not use; the task stops. */
export class FolderAccessDeclinedFailure extends Failure {
  /** `cancelled`: the person chose Cancel; else the question was withdrawn as the task stopped. */
  constructor(
    public readonly folder: string,
    public readonly cancelled: boolean,
  ) {
    super();
  }
}
