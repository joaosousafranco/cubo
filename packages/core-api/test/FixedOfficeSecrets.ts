import type { OfficeSecrets } from '../src/domain/ports/OfficeSecrets';

/** The office's secrets as a test sets them. */
export class FixedOfficeSecrets implements OfficeSecrets {
  constructor(public secrets: readonly string[] = []) {}

  async list(): Promise<readonly string[]> {
    return this.secrets;
  }
}
