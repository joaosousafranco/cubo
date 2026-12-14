import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { changesOf } from '../../domain/models/workspace/TaskCopy';
import { WorkspaceFailure } from '../../domain/models/workspace/WorkspaceFailure';
import type { Checkpoints } from '../../domain/ports/Checkpoints';
import { attempt, ContentStore, hashesOf, type Manifest, onDisk, stampFolder, walkFolder } from './FolderSnapshot';

const NAME = /^[\w-]+$/;

const LATEST = 'latest';

const manifestSchema = z.object({
  files: z.record(z.string(), z.object({ hash: z.string(), size: z.number(), mtimeMs: z.number() })),
  links: z.record(z.string(), z.string()),
});

type Kept = { readonly files: Manifest; readonly links: Readonly<Record<string, string>> };

/**
 * Checkpoints kept by content under the office's data folder, per task in `<root>/<taskId>`: each file once, by its hash,
 * in `objects`, and each turn's list of files in `turns/<label>.json`. No program is needed; the folders a copy links to
 * (installed packages, caches, build output) are left out, as git's checkpoints leave them out.
 */
export class ContentCheckpoints implements Checkpoints {
  constructor(private readonly root: string) {}

  async take(taskId: string, folder: string, label: string): Promise<Result<void, WorkspaceFailure>> {
    if (!NAME.test(taskId) || !NAME.test(label))
      return Fail(new WorkspaceFailure('That checkpoint name is not valid.'));
    return attempt('The checkpoint could not be taken', async () => {
      const store = join(this.root, taskId);
      const latest = await this.read(store, LATEST);
      const files = await stampFolder(folder, await walkFolder(folder), latest?.files);
      const objects = new ContentStore(join(store, 'objects'));
      const kept: Record<string, Manifest[string]> = {};
      const links: Record<string, string> = {};
      for (const [path, stamp] of Object.entries(files)) {
        if (stamp.hash.startsWith('link:')) links[path] = stamp.hash.slice('link:'.length);
        else {
          await objects.put(onDisk(folder, path), stamp.hash);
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

  async changed(taskId: string, folder: string, label: string): Promise<Result<readonly string[], WorkspaceFailure>> {
    const [kept, failure] = await this.existing(taskId, label);
    if (failure) return Fail(failure);
    return attempt('The checkpoint could not be compared', async () => {
      const now = await stampFolder(folder, await walkFolder(folder), kept.files);
      return Ok(changesOf(hashesOfKept(kept), hashesOf(now)).map((change) => change.path));
    });
  }

  async restore(taskId: string, folder: string, label: string): Promise<Result<void, WorkspaceFailure>> {
    const [kept, failure] = await this.existing(taskId, label);
    if (failure) return Fail(failure);
    return attempt('The checkpoint could not be put back', async () => {
      const objects = new ContentStore(join(this.root, taskId, 'objects'));
      const now = await stampFolder(folder, await walkFolder(folder), kept.files);
      for (const change of changesOf(hashesOfKept(kept), hashesOf(now))) {
        const target = onDisk(folder, change.path);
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

  async drop(taskId: string): Promise<void> {
    if (NAME.test(taskId)) await rm(join(this.root, taskId), { recursive: true, force: true });
  }

  private existing(taskId: string, label: string): Promise<Result<Kept, WorkspaceFailure>> {
    return attempt('The checkpoint could not be read', async () => {
      const kept = NAME.test(taskId) && NAME.test(label) ? await this.read(join(this.root, taskId), label) : undefined;
      return kept ? Ok(kept) : Fail(new WorkspaceFailure('That turn has no checkpoint.'));
    });
  }

  private async read(store: string, label: string): Promise<Kept | undefined> {
    const path = join(store, 'turns', `${label}.json`);
    if (!existsSync(path)) return undefined;
    return manifestSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  }
}

function hashesOfKept(kept: Kept): Readonly<Record<string, string>> {
  return {
    ...hashesOf(kept.files),
    ...Object.fromEntries(Object.entries(kept.links).map(([path, target]) => [path, `link:${target}`])),
  };
}
