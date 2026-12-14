import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { Notice } from '#shared/contract/Notices';

import type { StorageFailure } from '../models/shared/failures/StorageFailure';

/** The notifications list, kept across runs. */
export type NoticeStore = {
  load(): Promise<Result<readonly Notice[], StorageFailure>>;
  save(notices: readonly Notice[]): Promise<Result<void, StorageFailure>>;
};
