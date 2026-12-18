import { USAGE_SOURCES } from '@cubo/contract/contract/Usage';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { StorageFailure } from '../../domain/models/StorageFailure';
import type { UsageEntry } from '../../domain/models/UsageEntry';
import type { UsageStore } from '../../domain/ports/UsageStore';
import { JsonFile } from '../json-file/JsonFile';

const count = z.number().nonnegative();

const entrySchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  floorId: z.string(),
  subject: z.object({
    kind: z.enum(USAGE_SOURCES),
    id: z.string(),
    title: z.string(),
    agentTypeId: z.string().optional(),
    staffId: z.string().optional(),
  }),
  turns: count,
  input: count,
  output: count,
  cachedRead: count,
  cachedWrite: count,
  total: count,
  resent: count,
  compactions: count.optional(),
  freed: count.optional(),
});

/** The token ledger in a private JSON file; entries it cannot read are left out. */
@Injectable()
export class JsonUsageStore implements UsageStore {
  private readonly file: JsonFile;

  constructor(folder: OfficeDataFolder) {
    this.file = new JsonFile(folder.path('usage.json'));
  }

  async load(): Promise<Result<readonly UsageEntry[], StorageFailure>> {
    const [content, failure] = await this.file.read();
    if (failure) return Fail(failure);
    const list = z.array(z.unknown()).safeParse(content);
    if (!list.success) return Ok([]);
    return Ok(
      list.data.flatMap((item) => {
        const entry = entrySchema.safeParse(item);
        return entry.success ? [entry.data] : [];
      }),
    );
  }

  save(entries: readonly UsageEntry[]): Promise<Result<void, StorageFailure>> {
    return this.file.write(entries);
  }
}
