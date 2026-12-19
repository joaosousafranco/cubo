import { type Notice, noticeSchema } from '@cubo/contract/contract/Notices';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { StorageFailure } from '../../domain/models/StorageFailure';
import type { NoticeStore } from '../../domain/ports/NoticeStore';
import { JsonFile } from '../json-file/JsonFile';

const NOTICES = z.array(z.unknown());

/** The notifications list in a private JSON file; notices it cannot read are left out. */
@Injectable()
export class JsonNoticeStore implements NoticeStore {
  private readonly file: JsonFile;

  constructor(folder: OfficeDataFolder) {
    this.file = new JsonFile(folder.globalPath('notices.json'));
  }

  async load(): Promise<Result<readonly Notice[], StorageFailure>> {
    const [content, failure] = await this.file.read();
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
    return this.file.write(notices);
  }
}
