import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { type Notice, noticeSchema } from '#shared/contract/Notices';

import type { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import type { NoticeStore } from '../../domain/ports/NoticeStore';
import { JsonFileWriter, readJson } from './JsonFile';

const NOTICES = z.array(z.unknown());

/** The notifications list in a private JSON file; notices it cannot read are left out. */
export class JsonNoticeStore implements NoticeStore {
  private readonly writer: JsonFileWriter;

  constructor(private readonly path: string) {
    this.writer = new JsonFileWriter(path);
  }

  async load(): Promise<Result<readonly Notice[], StorageFailure>> {
    const [content, failure] = await readJson(this.path);
    if (failure) return Fail(failure);
    const list = NOTICES.safeParse(content);
    if (!list.success) return Ok([]);
    return Ok(
      list.data.flatMap((item) => {
        const notice = noticeSchema.safeParse(item);
        return notice.success ? [notice.data] : [];
      }),
    );
  }

  save(notices: readonly Notice[]): Promise<Result<void, StorageFailure>> {
    return this.writer.write(notices);
  }
}
