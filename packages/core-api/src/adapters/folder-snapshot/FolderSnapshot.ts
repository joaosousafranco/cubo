import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir, readlink } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessRefusalCheck } from '../../domain/models/AccessRefusalCheck';
import type { AccessRefusal } from '../../domain/models/FolderAccessFailure';
import {
  type CopyLimits,
  CopyTooLargeFailure,
  type Hashes,
  LEFT_OUT_FOLDERS,
  LINKED_FOLDERS,
} from '../../domain/models/TaskCopy';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';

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

/** A folder walked for a copy, with the paths the system would not let the office read or list, each once. */
export type CopyScan = FolderScan & { readonly refused: readonly AccessRefusal[] };

type Walked = { readonly scan: FolderScan; readonly tooLarge?: CopyTooLargeFailure };

/** Folders walked, their files stamped by content: what checkpoints and task copies are made of. */
@Injectable()
export class FolderSnapshot {
  constructor(
    private readonly errors: FileSystemErrors,
    private readonly accessRefusalCheck: AccessRefusalCheck,
  ) {}

  /** Where a path inside a folder is on disk. */
  onDisk(root: string, path: string): string {
    return join(root, ...path.split('/'));
  }

  /**
   * Walks a folder; stops as soon as it holds more files or bytes than a copy takes. A path the office may not read or
   * list is set aside as refused and the walk goes on; a folder that cannot be listed is not entered.
   */
  async scan(root: string, limits: CopyLimits): Promise<Result<CopyScan, CopyTooLargeFailure>> {
    const refused: AccessRefusal[] = [];
    const { scan, tooLarge } = await this.walking(root, limits, refused);
    return tooLarge ? Fail(tooLarge) : Ok({ ...scan, refused });
  }

  /** Walks a folder, all of it. */
  async walk(root: string): Promise<FolderScan> {
    return (await this.walking(root)).scan;
  }

  /** A file's content hash; a link's is where it leads, so a changed target counts as a change. */
  async hashOf(root: string, file: FoundFile): Promise<string> {
    if (file.link !== undefined) return `link:${file.link}`;
    const hash = createHash('sha256');
    await pipeline(createReadStream(this.onDisk(root, file.path)), hash);
    return hash.digest('hex');
  }

  /** Stamps every file a scan found, reading again only those whose size or time differ from the earlier stamps. */
  async stamp(root: string, scan: FolderScan, earlier: Manifest = {}): Promise<Manifest> {
    const manifest: Record<string, Stamp> = {};
    for (const file of scan.files) {
      const before = earlier[file.path];
      const same = before && before.size === file.size && before.mtimeMs === file.mtimeMs;
      manifest[file.path] = {
        hash: same ? before.hash : await this.hashOf(root, file),
        size: file.size,
        mtimeMs: file.mtimeMs,
      };
    }
    return manifest;
  }

  /** Each file's hash, by path. */
  hashesOf(manifest: Manifest): Hashes {
    return Object.fromEntries(Object.entries(manifest).map(([path, stamp]) => [path, stamp.hash]));
  }

  /** Runs file system work, giving any error back as a workspace failure that says what was being done. */
  async attempt<T, F extends Failure | undefined>(
    what: string,
    work: () => Promise<Result<T, F>>,
  ): Promise<Result<T, F | WorkspaceFailure>> {
    try {
      return await work();
    } catch (error) {
      return Fail(new WorkspaceFailure(`${what}: ${this.errors.messageOf(error)}`));
    }
  }

  private async walking(
    root: string,
    limits?: CopyLimits,
    refused?: AccessRefusal[],
  ): Promise<Walked> {
    const files: FoundFile[] = [];
    const folders: string[] = [];
    const linked: string[] = [];
    let bytes = 0;
    const pending = [''];
    for (let folder = pending.pop(); folder !== undefined; folder = pending.pop()) {
      const entries = await this.settle(root, refused, folder, 'list', () =>
        readdir(this.onDisk(root, folder), { withFileTypes: true }),
      );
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
        const info = await this.settle(root, refused, path, 'read', () =>
          lstat(this.onDisk(root, path)),
        );
        if (!info) continue;
        const link = entry.isSymbolicLink() ? await readlink(this.onDisk(root, path)) : undefined;
        files.push({
          path,
          size: info.size,
          mtimeMs: info.mtimeMs,
          ...(link === undefined ? {} : { link }),
        });
        bytes += link === undefined ? info.size : 0;
        if (limits && (files.length > limits.files || bytes > limits.bytes)) {
          return {
            scan: { files, folders, linked, bytes },
            tooLarge: new CopyTooLargeFailure(files.length, bytes),
          };
        }
      }
    }
    return { scan: { files, folders: folders.sort(), linked: linked.sort(), bytes } };
  }

  /** Without a list to set them aside in, a refused path fails the walk as any other error does. */
  private async settle<T>(
    root: string,
    refused: AccessRefusal[] | undefined,
    path: string,
    operation: 'read' | 'list',
    work: () => Promise<T>,
  ): Promise<T | undefined> {
    try {
      return await work();
    } catch (error) {
      const code = this.errors.codeOf(error);
      if (!refused || !this.accessRefusalCheck.isAccessRefused(code)) throw error;
      refused.push({ path, at: this.onDisk(root, path), operation, code });
      return undefined;
    }
  }
}
