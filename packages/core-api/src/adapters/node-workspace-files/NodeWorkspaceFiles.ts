import { constants, type Stats } from 'node:fs';
import {
  type FileHandle,
  lstat,
  mkdir,
  open,
  readdir,
  realpath,
  rename,
  rm,
  rmdir,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { FileExistsFailure } from '../../domain/models/FileExistsFailure';
import { FileNotFoundFailure } from '../../domain/models/FileNotFoundFailure';
import { FileNotReadableFailure } from '../../domain/models/FileNotReadableFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type EntryKind,
  type FileContent,
  type FileEntry,
  Files,
  type Listing,
  MAX_ENTRIES,
  MAX_READ_BYTES,
  type RawFile,
} from '../../domain/models/Files';
import { InvalidPathFailure } from '../../domain/models/InvalidPathFailure';
import type {
  FileChangeFailure,
  FileFailure,
  WorkspaceFiles,
} from '../../domain/ports/WorkspaceFiles';

/** Folders a scan for changed files never goes into. */
const SKIPPED = new Set(['.git', 'node_modules']);

/** The most entries a scan for changed files looks at, so a huge folder does not hold the office up. */
const SCAN_LIMIT = 50_000;

type Located = { readonly absolute: string; readonly relative: string; readonly info: Stats };

type Entry = { readonly absolute: string; readonly info: Stats };

/** A workspace's files on this computer's disk. */
@Injectable()
export class NodeWorkspaceFiles implements WorkspaceFiles {
  constructor(private readonly files: Files) {}

  async list(root: string, path: string): Promise<Result<Listing, FileFailure>> {
    const [located, failure] = await this.locate(root, path, 'folder');
    if (failure) return Fail(failure);
    // A folder the account may not list is said so, like a file it may not open, rather than failing the request.
    const names = await this.quietly(readdir(located.absolute, { withFileTypes: true }));
    if (!names) return Fail(new FileNotReadableFailure(path));
    const entries: FileEntry[] = [];
    for (const dirent of names) {
      if (dirent.name === '.git') continue;
      const entryPath = this.files.childPath(path, dirent.name);
      const info = await this.quietly(stat(join(located.absolute, dirent.name)));
      if (!info) continue;
      entries.push(
        info.isDirectory()
          ? { name: dirent.name, path: entryPath, kind: 'folder' }
          : { name: dirent.name, path: entryPath, kind: 'file', size: info.size },
      );
    }
    const sorted = this.files.sortEntries(entries);
    return Ok({ entries: sorted.slice(0, MAX_ENTRIES), truncated: sorted.length > MAX_ENTRIES });
  }

  async read(root: string, path: string): Promise<Result<FileContent, FileFailure>> {
    const [located, failure] = await this.locate(root, path, 'file');
    if (failure) return Fail(failure);
    // A file the account may not open is said so, and a reader of the folder (the floor's interview) goes on without it.
    const file = await this.quietly(open(located.absolute, 'r'));
    if (!file) return Fail(new FileNotReadableFailure(path));
    try {
      const { size } = await file.stat();
      if (size > MAX_READ_BYTES) return Ok(this.files.contentOf(new Uint8Array(), size));
      const buffer = new Uint8Array(size);
      const { bytesRead } = await file.read(buffer, 0, size, 0);
      return Ok(this.files.contentOf(buffer.subarray(0, bytesRead), size));
    } finally {
      await file.close();
    }
  }

  async resolve(root: string, path: string): Promise<Result<string, FileFailure>> {
    const [located, failure] = await this.locate(root, path, 'file');
    return failure ? Fail(failure) : Ok(located.relative);
  }

  async openRaw(root: string, path: string): Promise<Result<RawFile, FileFailure>> {
    const [located, failure] = await this.locate(root, path, 'file');
    if (failure) return Fail(failure);
    // Not through a link at the end of the path (the flag does nothing on Windows, where the check below stands alone).
    // Not waiting on a pipe swapped in since the first look: opening one would block until something writes to it.
    const file = await this.quietly(
      this.openFile(
        located.absolute,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      ),
    );
    if (!file) return Fail(new FileNotReadableFailure(path));
    // Every way out but the one that hands the file over closes it.
    let handedOver = false;
    try {
      const opened = await file.stat();
      if (!opened.isFile()) return Fail(new FileNotReadableFailure(path));
      // Whatever was opened is what the path leads to now, and that is inside the workspace: a folder or link swapped since
      // the first look changes the answer here, never what is sent.
      // A hard link to a file outside the workspace, made inside it, is not told apart from the file itself: that risk is
      // accepted, as whoever can make the link can already read the file.
      const [now, nowFailure] = await this.locate(root, path, 'file');
      if (nowFailure || now.info.ino !== opened.ino || now.info.dev !== opened.dev)
        return Fail(nowFailure ?? new FileNotReadableFailure(path));
      handedOver = true;
      return Ok({
        path: now.relative,
        size: opened.size,
        modifiedAt: opened.mtime,
        read: (start, end) => file.createReadStream({ start, end, autoClose: false }),
        close: () => file.close(),
      });
    } finally {
      if (!handedOver) await file.close();
    }
  }

  async create(
    root: string,
    path: string,
    kind: 'file' | 'folder',
  ): Promise<Result<void, FileChangeFailure>> {
    const [target, failure] = await this.freePath(root, path);
    if (failure) return Fail(failure);
    if (kind === 'folder') await mkdir(target);
    else await writeFile(target, '', { flag: 'wx' });
    return Ok(undefined);
  }

  async write(root: string, path: string, text: string): Promise<Result<void, FileFailure>> {
    const [located, failure] = await this.locate(root, path, 'file');
    if (failure) return Fail(failure);
    await writeFile(located.absolute, text, 'utf8');
    return Ok(undefined);
  }

  async move(root: string, from: string, to: string): Promise<Result<void, FileChangeFailure>> {
    const [located, failure] = await this.locate(root, from, 'any');
    if (failure) return Fail(failure);
    const [target, targetFailure] = await this.freePath(root, to);
    if (targetFailure) return Fail(targetFailure);
    await rename(located.absolute, target);
    return Ok(undefined);
  }

  async remove(root: string, path: string): Promise<Result<void, FileFailure>> {
    const [located, failure] = await this.locate(root, path, 'any');
    if (failure) return Fail(failure);
    if (located.relative === '') return Fail(new InvalidPathFailure(path));
    await rm(located.absolute, { recursive: true, force: true });
    return Ok(undefined);
  }

  async entryKind(root: string, path: string): Promise<Result<EntryKind, FileFailure>> {
    const [entry, failure] = await this.entryAt(root, path);
    if (failure) return Fail(failure);
    if (entry.info.isSymbolicLink()) return Ok('link');
    return Ok(entry.info.isFile() ? 'file' : 'other');
  }

  async unlink(root: string, path: string): Promise<Result<void, FileFailure>> {
    const [entry, failure] = await this.entryAt(root, path);
    if (failure) return Fail(failure);
    if (entry.info.isDirectory()) return Fail(new InvalidPathFailure(path));
    const removed = await this.quietly(unlink(entry.absolute).then(() => true));
    return removed ? Ok(undefined) : Fail(new FileNotReadableFailure(path));
  }

  async removeEmptyFolder(root: string, path: string): Promise<Result<boolean, FileFailure>> {
    const [entry, failure] = await this.entryAt(root, path);
    if (failure) return Fail(failure);
    if (!entry.info.isDirectory()) return Ok(false);
    return Ok((await this.quietly(rmdir(entry.absolute).then(() => true))) ?? false);
  }

  async find(
    root: string,
    words: readonly string[],
    limit: number,
  ): Promise<
    Result<{ readonly paths: readonly string[]; readonly truncated: boolean }, FileFailure>
  > {
    const [located, failure] = await this.locate(root, '', 'folder');
    if (failure) return Fail(failure);
    const wanted = words.map((word) => word.toLowerCase());
    const found: string[] = [];
    const folders = [''];
    let seen = 0;
    while (folders.length > 0 && seen < SCAN_LIMIT) {
      const folder = folders.shift()!;
      const dirents =
        (await this.quietly(readdir(join(located.absolute, folder), { withFileTypes: true }))) ??
        [];
      for (const dirent of dirents) {
        seen += 1;
        const path = this.files.childPath(folder, dirent.name);
        if (dirent.isDirectory()) {
          if (!SKIPPED.has(dirent.name)) folders.push(path);
        } else if (dirent.isFile() && wanted.every((word) => path.toLowerCase().includes(word))) {
          found.push(path);
        }
      }
    }
    found.sort((a, b) => a.length - b.length || a.localeCompare(b));
    return Ok({ paths: found.slice(0, limit), truncated: found.length > limit });
  }

  async changedSince(
    root: string,
    since: string,
    limit: number,
  ): Promise<
    Result<{ readonly paths: readonly string[]; readonly truncated: boolean }, FileFailure>
  > {
    const [located, failure] = await this.locate(root, '', 'folder');
    if (failure) return Fail(failure);
    const after = Date.parse(since);
    const found: { path: string; at: number }[] = [];
    const folders = [''];
    let seen = 0;
    while (folders.length > 0 && seen < SCAN_LIMIT) {
      const folder = folders.shift()!;
      const dirents =
        (await this.quietly(readdir(join(located.absolute, folder), { withFileTypes: true }))) ??
        [];
      for (const dirent of dirents) {
        seen += 1;
        const path = this.files.childPath(folder, dirent.name);
        if (dirent.isDirectory()) {
          if (!SKIPPED.has(dirent.name)) folders.push(path);
          continue;
        }
        if (!dirent.isFile()) continue;
        const info = await this.quietly(lstat(join(located.absolute, path)));
        if (info && info.mtimeMs > after) found.push({ path, at: info.mtimeMs });
      }
    }
    found.sort((a, b) => b.at - a.at || a.path.localeCompare(b.path));
    return Ok({
      paths: found.slice(0, limit).map((file) => file.path),
      truncated: found.length > limit,
    });
  }

  /** The path on disk, once its real place (links followed) is known to be inside the workspace's real place. */
  /** Protected so a test can change the disk between two looks. */
  protected async locate(
    root: string,
    path: string,
    kind: 'file' | 'folder' | 'any',
  ): Promise<Result<Located, FileFailure>> {
    const top = await this.quietly(realpath(root));
    if (!top) return Fail(new FileNotFoundFailure(''));
    const target = await this.quietly(realpath(join(top, path)));
    if (!target) return Fail(new FileNotFoundFailure(path));
    const inside = relative(top, target);
    // `relative` gives an absolute path (a drive) on Windows when the two are on different drives; on other systems a name
    // such as `a:b.txt` is only a name.
    if (inside.startsWith('..') || inside.includes(`..${sep}`) || isAbsolute(inside)) {
      return Fail(new InvalidPathFailure(path));
    }
    const info = await this.statOf(target);
    if (!info) return Fail(new FileNotFoundFailure(path));
    const fits = kind === 'any' || (kind === 'folder' ? info.isDirectory() : info.isFile());
    if (!fits) return Fail(new FileNotFoundFailure(path));
    return Ok({ absolute: target, relative: inside.split(sep).join('/'), info });
  }

  /** Protected so a test can make the disk refuse at the moment a file is opened. */
  protected openFile(absolute: string, flags: number): Promise<FileHandle> {
    return open(absolute, flags);
  }

  /** Protected so a test can make the disk refuse at the moment a file is looked at. */
  protected statOf(absolute: string): Promise<Stats | undefined> {
    return this.quietly(stat(absolute));
  }

  /**
   * What is at a path itself, a link not followed: its folder (links followed) must be inside the workspace, and its name
   * a plain name.
   */
  private async entryAt(root: string, path: string): Promise<Result<Entry, FileFailure>> {
    const slash = path.lastIndexOf('/');
    const name = path.slice(slash + 1);
    if (!name || name === '.' || name === '..' || name.includes('\\'))
      return Fail(new InvalidPathFailure(path));
    const [folder, failure] = await this.locate(root, path.slice(0, Math.max(slash, 0)), 'folder');
    if (failure) return Fail(failure);
    const absolute = join(folder.absolute, name);
    const info = await this.quietly(lstat(absolute));
    return info ? Ok({ absolute, info }) : Fail(new FileNotFoundFailure(path));
  }

  /**
   * Where a new file or folder goes: its folder must be in the workspace and the path free. A link with nothing behind it
   * counts as taken.
   */
  private async freePath(root: string, path: string): Promise<Result<string, FileChangeFailure>> {
    const slash = path.lastIndexOf('/');
    const name = path.slice(slash + 1);
    if (!name) return Fail(new InvalidPathFailure(path));
    const [folder, failure] = await this.locate(root, path.slice(0, Math.max(slash, 0)), 'folder');
    if (failure) return Fail(failure);
    const target = join(folder.absolute, name);
    if (await this.quietly(lstat(target))) return Fail(new FileExistsFailure(path));
    return Ok(target);
  }

  /** What the file system gives, or nothing when it refuses: a file gone since the folder was read, or a folder locked. */
  private quietly<T>(promise: Promise<T>): Promise<T | undefined> {
    return promise.catch(() => undefined);
  }
}
