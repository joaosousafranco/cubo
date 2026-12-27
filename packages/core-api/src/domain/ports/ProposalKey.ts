import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/StorageFailure';

/** The office's own key for the digest of a tool proposal's plan. It is never shown, and no agent has it. */
export abstract class ProposalKey {
  /** The key, the same for as long as the office's data folder lives, or why it cannot be had. */
  abstract key(): Result<string, StorageFailure>;
}
