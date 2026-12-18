import type { Notice } from '@cubo/contract/contract/Notices';
import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { StorageFailure } from '../models/StorageFailure';

/** The notifications list, kept across runs. */
export abstract class NoticeStore {
  abstract load(): Promise<Result<readonly Notice[], StorageFailure>>;
  abstract save(notices: readonly Notice[]): Promise<Result<void, StorageFailure>>;
}
