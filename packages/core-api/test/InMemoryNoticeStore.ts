import type { Notice } from '@cubo/contract/contract/Notices';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { StorageFailure } from '../src/domain/models/StorageFailure';
import type { NoticeStore } from '../src/domain/ports/NoticeStore';

export class InMemoryNoticeStore implements NoticeStore {
  failing = false;
  savingFails = false;

  constructor(public saved: readonly Notice[] = []) {}

  async load(): Promise<Result<readonly Notice[], StorageFailure>> {
    return this.failing ? Fail(new StorageFailure(new Error('disk'))) : Ok(this.saved);
  }

  async save(notices: readonly Notice[]): Promise<Result<void, StorageFailure>> {
    if (this.savingFails) return Fail(new StorageFailure(new Error('disk')));
    this.saved = notices;
    return Ok(undefined);
  }
}
