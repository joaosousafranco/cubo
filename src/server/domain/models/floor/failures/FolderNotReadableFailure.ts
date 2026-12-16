import { Failure } from '@jsfsi-core/ts-crossplatform';

import { type AccessSystem, accessFixFor } from '#shared/kernel/FolderAccess';

/**
 * The operating system does not let the office open this folder. It says how the person gives their account access on
 * their system (`why`), with the command to type where there is one; the office never changes access itself.
 */
export class FolderNotReadableFailure extends Failure {
  public readonly fix?: string;

  constructor(
    public readonly path: string,
    public readonly why: AccessSystem,
  ) {
    super();
    const fix = accessFixFor(why, [path]);
    if (fix) this.fix = fix;
  }
}
