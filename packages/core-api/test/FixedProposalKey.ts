import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { StorageFailure } from '../src/domain/models/StorageFailure';
import { ProposalKey } from '../src/domain/ports/ProposalKey';

/** A proposal key a test picks, so a digest is the same in every run. A test can make it unreadable. */
export class FixedProposalKey extends ProposalKey {
  unreadable = false;

  constructor(private readonly value = 'test-proposal-key') {
    super();
  }

  key(): Result<string, StorageFailure> {
    return this.unreadable ? Fail(new StorageFailure('proposal-key')) : Ok(this.value);
  }
}
