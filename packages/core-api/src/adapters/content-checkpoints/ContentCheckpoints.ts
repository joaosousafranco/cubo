import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StoredIds } from '../../domain/models/StoredIds';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskCopyMerge } from '../../domain/models/TaskCopyMerge';
import type { TaskPlace } from '../../domain/models/TaskPlace';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import type { Checkpoints } from '../../domain/ports/Checkpoints';
import { ContentStore } from '../content-store/ContentStore';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderSnapshot, type Manifest } from '../folder-snapshot/FolderSnapshot';

const LATEST = 'latest';

const manifestSchema = z.object({
  files: z.record(
    z.string(),
    z.object({ hash: z.string(), size: z.number(), mtimeMs: z.number() }),
  ),
  links: z.record(z.string(), z.string()),
});

type Kept = { readonly files: Manifest; readonly links: Readonly<Record<string, string>> };

/**
 * Checkpoints kept by content under the office's data folder, per task in `snapshots` of the task's folder on its
 * floor: each file once, by its hash, in `objects`, and each turn's list of files in `turns/<label>.json`. No program
 * is needed; the folders a copy links to (installed packages, caches, build output) are left out, as git's checkpoints
 * leave them out.
 */
@Injectable()
export class ContentCheckpoints implements Checkpoints {
  constructor(
    private readonly folder: OfficeDataFolder,
    private readonly snapshot: FolderSnapshot,
    private readonly taskCopyMerge: TaskCopyMerge,
    private readonly ids: StoredIds,
  ) {}

  async take(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<void, WorkspaceFailure>> {
    const store = this.storeOf(place);
    if (!store || !this.ids.isSafe(label))
      return Fail(new WorkspaceFailure('That checkpoint name is not valid.'));
    return this.snapshot.attempt('The checkpoint could not be taken', async () => {
      const latest = await this.read(store, LATEST);
      const files = await this.snapshot.stamp(
        folder,
        await this.snapshot.walk(folder),
        latest?.files,
      );
      const objects = new ContentStore(join(store, 'objects'));
      const kept: Record<string, Manifest[string]> = {};
      const links: Record<string, string> = {};
      for (const [path, stamp] of Object.entries(files)) {
        if (stamp.hash.startsWith('link:')) links[path] = stamp.hash.slice('link:'.length);
        else {
          await objects.put(this.snapshot.onDisk(folder, path), stamp.hash);
          kept[path] = stamp;
        }
      }
      const text = JSON.stringify({ files: kept, links });
      await mkdir(join(store, 'turns'), { recursive: true });
      await writeFile(join(store, 'turns', `${label}.json`), text);
      await writeFile(join(store, 'turns', `${LATEST}.json`), text);
      return Ok(undefined);
    });
  }

  async changed(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<readonly string[], WorkspaceFailure>> {
    const [found, failure] = await this.existing(place, label);
    if (failure) return Fail(failure);
    const { kept } = found;
    return this.snapshot.attempt('The checkpoint could not be compared', async () => {
      const now = await this.snapshot.stamp(folder, await this.snapshot.walk(folder), kept.files);
      return Ok(
        this.taskCopyMerge
          .changesOf(this.hashesOfKept(kept), this.snapshot.hashesOf(now))
          .map((change) => change.path),
      );
    });
  }

  async restore(
    place: TaskPlace,
    folder: string,
    label: string,
  ): Promise<Result<void, WorkspaceFailure>> {
    const [found, failure] = await this.existing(place, label);
    if (failure) return Fail(failure);
    const { store, kept } = found;
    return this.snapshot.attempt('The checkpoint could not be put back', async () => {
      const objects = new ContentStore(join(store, 'objects'));
      const now = await this.snapshot.stamp(folder, await this.snapshot.walk(folder), kept.files);
      for (const change of this.taskCopyMerge.changesOf(
        this.hashesOfKept(kept),
        this.snapshot.hashesOf(now),
      )) {
        const target = this.snapshot.onDisk(folder, change.path);
        await rm(target, { force: true });
        const stamp = kept.files[change.path];
        const link = kept.links[change.path];
        if (stamp) await objects.copyTo(stamp.hash, target);
        if (link !== undefined) {
          await mkdir(dirname(target), { recursive: true });
          await symlink(link, target);
        }
      }
      return Ok(undefined);
    });
  }

  async drop(place: TaskPlace): Promise<void> {
    const store = this.storeOf(place);
    if (store) await rm(store, { recursive: true, force: true });
  }

  private storeOf(place: TaskPlace): string | undefined {
    return this.ids.isSafePlace(place)
      ? this.folder.floorPath(place.floorId, 'tasks', place.taskId, 'snapshots')
      : undefined;
  }

  /** The task's store and the checkpoint kept there under the label. */
  private existing(
    place: TaskPlace,
    label: string,
  ): Promise<Result<{ store: string; kept: Kept }, WorkspaceFailure>> {
    return this.snapshot.attempt('The checkpoint could not be read', async () => {
      const store = this.storeOf(place);
      const kept = store && this.ids.isSafe(label) ? await this.read(store, label) : undefined;
      return store && kept
        ? Ok({ store, kept })
        : Fail(new WorkspaceFailure('That turn has no checkpoint.'));
    });
  }

  private async read(store: string, label: string): Promise<Kept | undefined> {
    const path = join(store, 'turns', `${label}.json`);
    if (!existsSync(path)) return undefined;
    return manifestSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  }

  private hashesOfKept(kept: Kept): Readonly<Record<string, string>> {
    return {
      ...this.snapshot.hashesOf(kept.files),
      ...Object.fromEntries(
        Object.entries(kept.links).map(([path, target]) => [path, `link:${target}`]),
      ),
    };
  }
}
