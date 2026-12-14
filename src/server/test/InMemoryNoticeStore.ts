import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { Notice } from '#shared/contract/Notices';

import { StorageFailure } from '../domain/models/shared/failures/StorageFailure';
import type { NoticeStore } from '../domain/ports/NoticeStore';

export class InMemoryNoticeStore implements NoticeStore {
  failing = false;

  constructor(public saved: readonly Notice[] = []) {}

  async load(): Promise<Result<readonly Notice[], StorageFailure>> {
    return this.failing ? Fail(new StorageFailure(new Error('disk'))) : Ok(this.saved);
  }

  async save(notices: readonly Notice[]): Promise<Result<void, StorageFailure>> {
    this.saved = notices;
    return Ok(undefined);
  }
}
