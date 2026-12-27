import type { Result } from '@jsfsi-core/ts-crossplatform';
import type { StorageFailure } from '../models/StorageFailure';

/** The secrets of the office, which no outside text may carry into an agent's conversation: its token, the key of its tool proposals when it has one, and its connections' sign-ins. */
export abstract class OfficeSecrets {
  /** Fails when a secret cannot be read: a caller that hides secrets must not go on with some of them missing. */
  abstract list(): Promise<Result<readonly string[], StorageFailure>>;
}
