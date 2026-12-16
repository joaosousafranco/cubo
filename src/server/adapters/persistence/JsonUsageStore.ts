import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { USAGE_SOURCES } from '#shared/contract/Usage';

import type { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import type { UsageEntry } from '../../domain/models/usage/UsageEntry';
import type { UsageStore } from '../../domain/ports/UsageStore';
import { JsonFileWriter, readJson } from './JsonFile';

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
export class JsonUsageStore implements UsageStore {
  private readonly writer: JsonFileWriter;

  constructor(private readonly path: string) {
    this.writer = new JsonFileWriter(path);
  }

  async load(): Promise<Result<readonly UsageEntry[], StorageFailure>> {
    const [content, failure] = await readJson(this.path);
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
    return this.writer.write(entries);
  }
}
