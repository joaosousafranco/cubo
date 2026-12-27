import { Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { StorageFailure } from '../src/domain/models/StorageFailure';
import { ProposalKey } from '../src/domain/ports/ProposalKey';

/** A proposal key a test picks, so a digest is the same in every run. */
export class FixedProposalKey extends ProposalKey {
  constructor(private readonly value = 'test-proposal-key') {
    super();
  }

  key(): Result<string, StorageFailure> {
    return Ok(this.value);
  }
}
