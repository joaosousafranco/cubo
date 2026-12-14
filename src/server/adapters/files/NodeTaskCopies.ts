import { constants, copyFile, lstat, mkdir, open, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import {
  contentOf,
  type FileContent,
  isBinary,
  MAX_READ_BYTES,
  type TaskArtifact,
} from '../../domain/models/files/Files';
import {
  type AcceptReport,
  type ConflictPick,
  type CopyConflict,
  type CopyLimits,
  type CopyTooLargeFailure,
  changesOf,
  type Hashes,
  MAX_COPY_BYTES,
  MAX_COPY_FILES,
  type MergeSide,
  mergeFile,
  planAccept,
  type TaskCopy,
} from '../../domain/models/workspace/TaskCopy';
import { WorkspaceFailure } from '../../domain/models/workspace/WorkspaceFailure';
import type { TaskCopies } from '../../domain/ports/TaskCopies';
import {
  attempt,
  ContentStore,
  codeOf,
  hashesOf,
  hashOf,
  type Manifest,
  onDisk,
  scanFolder,
  stampFolder,
  walkFolder,
} from './FolderSnapshot';

const NAME = /^[\w-]+$/;

/** What another program holding a file open, or a file that may not be written, looks like. */
const LOCKED = new Set(['EBUSY', 'EPERM', 'EACCES']);

const baseSchema = z.object({
  source: z.string(),
  manifest: z.record(z.string(), z.object({ hash: z.string(), size: z.number(), mtimeMs: z.number() })),
});

type Base = { readonly source: string; readonly manifest: Manifest };

/** A file to write to the floor: the task's version as it is, or a merged text. */
type Write = { readonly path: string; readonly text?: string };

/**
 * Task copies under the office's data folder, in `<root>/<taskId>`: the copy in `files`, the base's stamps in `base.json`
 * and the base's text files, by hash, in `base`. Files are cloned where the file system can (copy-on-write), and the
 * folders a copy links to are symbolic links, or directory junctions on Windows, which need no rights.
 */
export class NodeTaskCopies implements TaskCopies {
  constructor(
    private readonly root: string,
    private readonly limits: CopyLimits = { files: MAX_COPY_FILES, bytes: MAX_COPY_BYTES },
    private readonly platform: NodeJS.Platform = process.platform,
  ) {}

  async create(taskId: string, source: string): Promise<Result<TaskCopy, WorkspaceFailure | CopyTooLargeFailure>> {
    if (!NAME.test(taskId)) return Fail(new WorkspaceFailure('That task cannot have a copy.'));
    const folder = join(this.root, taskId);
    const [copy, failure] = await attempt('The task’s copy could not be made', () =>
      this.copy(taskId, resolve(source), folder),
    );
    if (!failure) return Ok(copy);
    await attempt('', async () => Ok(await rm(folder, { recursive: true, force: true })));
    return Fail(failure);
  }

  changes(copy: TaskCopy): Promise<Result<readonly TaskArtifact[], WorkspaceFailure>> {
    return attempt('The task’s changes could not be read', async () => {
      const base = await this.base(copy);
      const now = await stampFolder(copy.path, await walkFolder(copy.path), base.manifest);
      return Ok(changesOf(hashesOf(base.manifest), hashesOf(now)));
    });
  }

  atBase(copy: TaskCopy, path: string): Promise<Result<FileContent | undefined, WorkspaceFailure>> {
    return attempt('The file as the task began could not be read', async () => {
      const stamp = (await this.base(copy)).manifest[path];
      if (!stamp) return Ok(undefined);
      const store = this.store(copy);
      if (!store.has(stamp.hash)) return Ok({ kind: 'tooLarge', size: stamp.size });
      return Ok(contentOf(new Uint8Array(await store.read(stamp.hash)), stamp.size));
    });
  }

  accept(
    copy: TaskCopy,
    picks: Readonly<Record<string, ConflictPick>>,
  ): Promise<Result<AcceptReport, WorkspaceFailure>> {
    return attempt('The task’s changes could not be accepted', async () => {
      const base = await this.base(copy);
      const baseHashes = hashesOf(base.manifest);
      const copyHashes = hashesOf(await stampFolder(copy.path, await walkFolder(copy.path), base.manifest));
      const touched = changesOf(baseHashes, copyHashes).map((change) => change.path);
      const floorHashes = await hashesAt(base.source, touched);
      const plan = planAccept(baseHashes, copyHashes, floorHashes);
      const writes: Write[] = plan.take.map((path) => ({ path }));
      const conflicts: CopyConflict[] = [];
      for (const path of plan.merge) {
        const sides = {
          base: await this.baseText(copy, base.manifest, path),
          floor: await textAt(base.source, path, floorHashes[path]),
          copy: await textAt(copy.path, path, copyHashes[path]),
        };
        const outcome = mergeFile(sides, picks[path]);
        if (outcome.kind === 'conflict') conflicts.push({ path, kind: outcome.conflict });
        if (outcome.kind === 'take') writes.push({ path });
        if (outcome.kind === 'write') writes.push({ path, text: outcome.text });
      }
      const locked = await lockedOf(base.source, writes);
      if (conflicts.length > 0 || locked.length > 0) return Ok({ conflicts, locked, written: 0 });
      // A file that turns out locked only now is reported, and the others are still written: accepting again finds
      // those already as the task left them.
      const failed: string[] = [];
      for (const write of writes) {
        try {
          await writeBack(copy.path, base.source, write, copyHashes[write.path]);
        } catch (error) {
          if (!LOCKED.has(codeOf(error))) throw error;
          failed.push(write.path);
        }
      }
      return Ok({ conflicts: [], locked: failed, written: writes.length - failed.length });
    });
  }

  remove(copy: TaskCopy): Promise<Result<void, WorkspaceFailure>> {
    // Links are removed, never followed: the floor's linked folders stay.
    return attempt('The task’s copy could not be removed', async () =>
      Ok(await rm(dirname(copy.path), { recursive: true, force: true, maxRetries: 2 })),
    );
  }

  private async copy(taskId: string, source: string, folder: string): Promise<Result<TaskCopy, CopyTooLargeFailure>> {
    const [scan, tooLarge] = await scanFolder(source, this.limits);
    if (tooLarge) return Fail(tooLarge);
    await rm(folder, { recursive: true, force: true });
    const path = join(folder, 'files');
    await mkdir(path, { recursive: true });
    for (const each of scan.folders) await mkdir(onDisk(path, each), { recursive: true });
    for (const file of scan.files) {
      if (file.link === undefined) {
        await copyFile(onDisk(source, file.path), onDisk(path, file.path), constants.COPYFILE_FICLONE);
      } else await symlink(file.link, onDisk(path, file.path));
    }
    const kind = this.platform === 'win32' ? 'junction' : 'dir';
    for (const each of scan.linked) await symlink(onDisk(source, each), onDisk(path, each), kind);
    const manifest = await stampFolder(path, await walkFolder(path));
    const store = new ContentStore(join(folder, 'base'));
    // Text files the viewer can show are kept as they began: what a diff and a three-way merge start from.
    for (const [file, stamp] of Object.entries(manifest)) {
      if (stamp.size <= MAX_READ_BYTES && !stamp.hash.startsWith('link:'))
        await store.put(onDisk(path, file), stamp.hash);
    }
    await writeFile(join(folder, 'base.json'), JSON.stringify({ source, manifest }));
    return Ok({ taskId, source, path });
  }

  private async base(copy: TaskCopy): Promise<Base> {
    return baseSchema.parse(JSON.parse(await readFile(join(dirname(copy.path), 'base.json'), 'utf8')));
  }

  private store(copy: TaskCopy): ContentStore {
    return new ContentStore(join(dirname(copy.path), 'base'));
  }

  private async baseText(copy: TaskCopy, manifest: Manifest, path: string): Promise<MergeSide> {
    const stamp = manifest[path];
    if (!stamp) return undefined;
    const store = this.store(copy);
    return store.has(stamp.hash) ? textOf(await store.read(stamp.hash)) : null;
  }
}

/** The hashes of the files at some paths of a folder, those it has. */
async function hashesAt(root: string, paths: readonly string[]): Promise<Hashes> {
  const hashes: Record<string, string> = {};
  for (const path of paths) {
    const info = await lstat(onDisk(root, path)).catch(() => undefined);
    if (!info) continue;
    hashes[path] = info.isSymbolicLink()
      ? `link:${await readlink(onDisk(root, path))}`
      : await hashOf(root, { path, size: info.size, mtimeMs: info.mtimeMs });
  }
  return hashes;
}

/** A file's text to merge: undefined when it has none, `null` when it is a link, too large, binary or not UTF-8. */
async function textAt(root: string, path: string, hash: string | undefined): Promise<MergeSide> {
  if (hash === undefined) return undefined;
  if (hash.startsWith('link:')) return null;
  const bytes = await readFile(onDisk(root, path));
  return bytes.length > MAX_READ_BYTES ? null : textOf(bytes);
}

function textOf(bytes: Buffer): string | null {
  if (isBinary(bytes)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

/** The floor's files about to be written that another program holds, or that may not be written. */
async function lockedOf(root: string, writes: readonly Write[]): Promise<string[]> {
  const locked: string[] = [];
  for (const { path } of writes) {
    try {
      await (await open(onDisk(root, path), 'r+')).close();
    } catch (error) {
      if (LOCKED.has(codeOf(error))) locked.push(path);
    }
  }
  return locked;
}

/** Writes one of the task's files to the floor: its merged text, or its version as it is (deleted when it deleted it). */
async function writeBack(copyRoot: string, floorRoot: string, write: Write, hash: string | undefined): Promise<void> {
  const target = onDisk(floorRoot, write.path);
  if (write.text !== undefined) {
    await writeFile(target, write.text);
    return;
  }
  await rm(target, { force: true });
  if (hash === undefined) return;
  await mkdir(dirname(target), { recursive: true });
  if (hash.startsWith('link:')) await symlink(await readlink(onDisk(copyRoot, write.path)), target);
  else await copyFile(onDisk(copyRoot, write.path), target, constants.COPYFILE_FICLONE);
}
