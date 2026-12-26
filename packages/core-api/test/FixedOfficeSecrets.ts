import { Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { StorageFailure } from '../src/domain/models/StorageFailure';
import type { OfficeSecrets } from '../src/domain/ports/OfficeSecrets';

/** The office's secrets as a test sets them. */
export class FixedOfficeSecrets implements OfficeSecrets {
  constructor(public secrets: readonly string[] = []) {}

  async list(): Promise<Result<readonly string[], StorageFailure>> {
    return Ok(this.secrets);
  }
}
