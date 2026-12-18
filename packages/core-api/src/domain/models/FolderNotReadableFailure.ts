import type { AccessSystem } from '@cubo/contract/kernel/FolderAccess';
import { Failure } from '@jsfsi-core/ts-crossplatform';

/**
 * The operating system does not let the office open this folder. It says how the person gives their account access on
 * their system (`why`), with the command to type where there is one (`fix`, from `FolderAccess.accessFixFor`); the office
 * never changes access itself.
 */
export class FolderNotReadableFailure extends Failure {
  public readonly fix?: string;

  constructor(
    public readonly path: string,
    public readonly why: AccessSystem,
    fix?: string,
  ) {
    super();
    if (fix) this.fix = fix;
  }
}
