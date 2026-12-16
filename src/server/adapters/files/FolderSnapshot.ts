import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { constants, copyFile, lstat, mkdir, readdir, readFile, readlink, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { type AccessRefusal, isAccessRefused } from '../../domain/models/workspace/FolderAccessFailure';
import {
  type CopyLimits,
  CopyTooLargeFailure,
  type Hashes,
  LEFT_OUT_FOLDERS,
  LINKED_FOLDERS,
} from '../../domain/models/workspace/TaskCopy';
import { WorkspaceFailure } from '../../domain/models/workspace/WorkspaceFailure';

/** A file found in a folder: a regular file, or a link with where it leads. */
export type FoundFile = {
  readonly path: string;
  readonly size: number;
  readonly mtimeMs: number;
  readonly link?: string;
};

/**
 * A folder walked: its files and folders (paths with "/" between folders), the folders a copy links to instead of
 * entering, and how many bytes its files hold.
 */
export type FolderScan = {
  readonly files: readonly FoundFile[];
  readonly folders: readonly string[];
  readonly linked: readonly string[];
  readonly bytes: number;
};

/** A file as a snapshot keeps it: its content hash, and its size and time to tell it unchanged without reading it. */
export type Stamp = { readonly hash: string; readonly size: number; readonly mtimeMs: number };

/** Every file of a folder by path. */
export type Manifest = Readonly<Record<string, Stamp>>;

/** Where a path inside a folder is on disk. */
export function onDisk(root: string, path: string): string {
  return join(root, ...path.split('/'));
}

/** A folder walked for a copy, with the paths the system would not let the office read or list, each once. */
export type CopyScan = FolderScan & { readonly refused: readonly AccessRefusal[] };

/**
 * Walks a folder; stops as soon as it holds more files or bytes than a copy takes. A path the office may not read or
 * list is set aside as refused and the walk goes on; a folder that cannot be listed is not entered.
 */
export async function scanFolder(root: string, limits: CopyLimits): Promise<Result<CopyScan, CopyTooLargeFailure>> {
  const refused: AccessRefusal[] = [];
  const { scan, tooLarge } = await walk(root, limits, refused);
  return tooLarge ? Fail(tooLarge) : Ok({ ...scan, refused });
}

/** Walks a folder, all of it. */
export async function walkFolder(root: string): Promise<FolderScan> {
  return (await walk(root)).scan;
}

async function walk(
  root: string,
  limits?: CopyLimits,
  refused?: AccessRefusal[],
): Promise<{ readonly scan: FolderScan; readonly tooLarge?: CopyTooLargeFailure }> {
  const files: FoundFile[] = [];
  const folders: string[] = [];
  const linked: string[] = [];
  let bytes = 0;
  const pending = [''];
  // Without a list to set them aside in, a refused path fails the walk as any other error does.
  const settle = async <T>(
    path: string,
    operation: 'read' | 'list',
    work: () => Promise<T>,
  ): Promise<T | undefined> => {
    try {
      return await work();
    } catch (error) {
      const code = codeOf(error);
      if (!refused || !isAccessRefused(code)) throw error;
      refused.push({ path, at: onDisk(root, path), operation, code });
      return undefined;
    }
  };
  for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
    const entries = await settle(folder, 'list', () => readdir(onDisk(root, folder), { withFileTypes: true }));
    for (const entry of entries ?? []) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      const directory = entry.isDirectory();
      if (directory && LEFT_OUT_FOLDERS.includes(entry.name)) continue;
      // A copy's linked folders are links themselves.
      if ((directory || entry.isSymbolicLink()) && LINKED_FOLDERS.includes(entry.name)) {
        linked.push(path);
        continue;
      }
      if (directory) {
        folders.push(path);
        pending.push(path);
        continue;
      }
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      // A folder the office may list but not enter gives no file's details.
      const info = await settle(path, 'read', () => lstat(onDisk(root, path)));
      if (!info) continue;
      const link = entry.isSymbolicLink() ? await readlink(onDisk(root, path)) : undefined;
      files.push({ path, size: info.size, mtimeMs: info.mtimeMs, ...(link === undefined ? {} : { link }) });
      bytes += link === undefined ? info.size : 0;
      if (limits && (files.length > limits.files || bytes > limits.bytes)) {
        return { scan: { files, folders, linked, bytes }, tooLarge: new CopyTooLargeFailure(files.length, bytes) };
      }
    }
  }
  return { scan: { files, folders: folders.sort(), linked: linked.sort(), bytes } };
}

/** A file's content hash; a link's is where it leads, so a changed target counts as a change. */
export async function hashOf(root: string, file: FoundFile): Promise<string> {
  if (file.link !== undefined) return `link:${file.link}`;
  const hash = createHash('sha256');
  await pipeline(createReadStream(onDisk(root, file.path)), hash);
  return hash.digest('hex');
}

/** Stamps every file a scan found, reading again only those whose size or time differ from the earlier stamps. */
export async function stampFolder(root: string, scan: FolderScan, earlier: Manifest = {}): Promise<Manifest> {
  const manifest: Record<string, Stamp> = {};
  for (const file of scan.files) {
    const before = earlier[file.path];
    const same = before && before.size === file.size && before.mtimeMs === file.mtimeMs;
    manifest[file.path] = {
      hash: same ? before.hash : await hashOf(root, file),
      size: file.size,
      mtimeMs: file.mtimeMs,
    };
  }
  return manifest;
}

/** Each file's hash, by path. */
export function hashesOf(manifest: Manifest): Hashes {
  return Object.fromEntries(Object.entries(manifest).map(([path, stamp]) => [path, stamp.hash]));
}

/**
 * Files by their content hash, each kept once, cloned from where it was where the file system can: what snapshots and a
 * copy's base keep their files in.
 */
export class ContentStore {
  constructor(private readonly root: string) {}

  has(hash: string): boolean {
    return existsSync(this.pathOf(hash));
  }

  /** Keeps a file under its hash, unless it is kept already. */
  async put(file: string, hash: string): Promise<void> {
    if (this.has(hash)) return;
    const target = this.pathOf(hash);
    await mkdir(dirname(target), { recursive: true });
    const partial = `${target}.partial`;
    await copyFile(file, partial, constants.COPYFILE_FICLONE);
    await rename(partial, target);
  }

  read(hash: string): Promise<Buffer> {
    return readFile(this.pathOf(hash));
  }

  /** Writes a kept file to a path, cloned where the file system can. */
  async copyTo(hash: string, target: string): Promise<void> {
    await mkdir(dirname(target), { recursive: true });
    await copyFile(this.pathOf(hash), target, constants.COPYFILE_FICLONE);
  }

  private pathOf(hash: string): string {
    return join(this.root, hash.slice(0, 2), hash);
  }
}

/** A file system error's code; empty when it has none. */
export function codeOf(error: unknown): string {
  return error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : '';
}

/** Runs file system work, giving any error back as a workspace failure that says what was being done. */
export async function attempt<T, F extends Failure | undefined>(
  what: string,
  work: () => Promise<Result<T, F>>,
): Promise<Result<T, F | WorkspaceFailure>> {
  try {
    return await work();
  } catch (error) {
    return Fail(new WorkspaceFailure(`${what}: ${messageOf(error)}`));
  }
}

/** What an error says. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
