import { USAGE_SOURCES } from '@cubo/contract/contract/Usage';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { StorageFailure } from '../../domain/models/StorageFailure';
import type { UsageEntry } from '../../domain/models/UsageEntry';
import type { UsageStore } from '../../domain/ports/UsageStore';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorDataFiles, type FloorRecords } from '../floor-split-repository/FloorDataFiles';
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

/** The token ledger, one private JSON file per floor; entries and files it cannot read are left out. */
@Injectable()
export class JsonUsageStore implements UsageStore, FloorRecords {
  private readonly files = new Map<string, JsonFile>();
  private readonly damaged = new Set<string>();

  constructor(
    private readonly folder: OfficeDataFolder,
    private readonly floorFiles: FloorDataFiles,
  ) {
    floorFiles.register(this);
  }

  /**
   * Every floor's entries. A floor's file that cannot be read is left out, unless no floor's file could be read for a
   * reason other than its content (no permission, say): then the ledger is not there to show, and that is reported.
   */
  async load(): Promise<Result<readonly UsageEntry[], StorageFailure>> {
    const floorIds = await this.floorFiles.floorIds();
    const perFloor = await Promise.all(floorIds.map((floorId) => this.read(floorId)));
    const unread = perFloor.flatMap(([, failure]) => (failure ? [failure] : []));
    if (floorIds.length > 0 && unread.length === floorIds.length) return Fail(this.joined(unread));
    return Ok(perFloor.flatMap(([entries]) => entries ?? []));
  }

  async save(entries: readonly UsageEntry[]): Promise<Result<void, StorageFailure>> {
    const floorIds = await this.floorFiles.floorIds();
    const results = await Promise.all(floorIds.map((floorId) => this.saveFloor(floorId, entries)));
    const failures = results.flatMap((failure) => (failure ? [failure] : []));
    return failures.length > 0 ? Fail(this.joined(failures)) : Ok(undefined);
  }

  async forgetFloor(floorId: string): Promise<void> {
    const path = this.folder.floorPath(floorId, 'usage.json');
    await this.files.get(path)?.settled();
    this.files.delete(path);
    this.damaged.delete(path);
  }

  /** Writes a floor's entries; a damaged file is left as it is, and a floor with no usage gets no file. */
  private async saveFloor(
    floorId: string,
    entries: readonly UsageEntry[],
  ): Promise<StorageFailure | undefined> {
    // The floors were read before a close that ended meanwhile: that floor's usage is gone with it.
    if (this.floorFiles.wasRemoved(floorId)) return undefined;
    const path = this.folder.floorPath(floorId, 'usage.json');
    if (this.damaged.has(path)) {
      return new StorageFailure(new Error(`${path} is damaged: fix or remove it.`));
    }
    const own = entries.filter((entry) => entry.floorId === floorId);
    if (own.length === 0 && !this.files.has(path)) return undefined;
    const [, failure] = await this.fileOf(floorId).write(own);
    return failure && new StorageFailure(new Error(`${path}: ${String(failure.error)}`));
  }

  /** One failure that names every file of the ones given. */
  private joined(failures: readonly StorageFailure[]): StorageFailure {
    return new StorageFailure(new Error(failures.map((each) => String(each.error)).join('\n')));
  }

  /** A floor's entries; a file that does not parse has none, and one that cannot be read at all is reported. */
  private async read(floorId: string): Promise<Result<readonly UsageEntry[], StorageFailure>> {
    const path = this.folder.floorPath(floorId, 'usage.json');
    const file = new JsonFile(path);
    const [content, failure] = await file.read();
    const list = z.array(z.unknown()).safeParse(content);
    if (failure || (content !== undefined && !list.success)) {
      this.damaged.add(path);
      return failure && !(failure.error instanceof SyntaxError)
        ? Fail(new StorageFailure(new Error(`${path}: ${String(failure.error)}`)))
        : Ok([]);
    }
    if (!list.success) return Ok([]);
    this.damaged.delete(path);
    if (!this.files.has(path)) this.files.set(path, file);
    return Ok(
      list.data.flatMap((item) => {
        const entry = entrySchema.safeParse(item);
        return entry.success ? [entry.data] : [];
      }),
    );
  }

  private fileOf(floorId: string): JsonFile {
    const path = this.folder.floorPath(floorId, 'usage.json');
    let file = this.files.get(path);
    if (!file) {
      file = new JsonFile(path);
      this.files.set(path, file);
    }
    return file;
  }
}
