import {
  access,
  constants,
  copyFile,
  lstat,
  mkdir,
  open,
  readFile,
  readlink,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type FixPaths, FolderAccess } from '@cubo/contract/kernel/FolderAccess';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AccessRefusalCheck } from '../../domain/models/AccessRefusalCheck';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  type FileContent,
  Files,
  MAX_READ_BYTES,
  type TaskArtifact,
} from '../../domain/models/Files';
import { type AccessRefusal, FolderAccessFailure } from '../../domain/models/FolderAccessFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StoredIds } from '../../domain/models/StoredIds';
import {
  type AcceptReport,
  type ConflictPick,
  type CopyConflict,
  type CopyLimits,
  type CopyTooLargeFailure,
  type Hashes,
  MAX_COPY_BYTES,
  MAX_COPY_FILES,
  type MergeSide,
  type TaskCopy,
} from '../../domain/models/TaskCopy';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskCopyMerge } from '../../domain/models/TaskCopyMerge';
import type { TaskPlace } from '../../domain/models/TaskPlace';
import { WorkspaceFailure } from '../../domain/models/WorkspaceFailure';
import type { CopyOptions, TaskCopies } from '../../domain/ports/TaskCopies';
import { ContentStore } from '../content-store/ContentStore';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FolderSnapshot, type Manifest } from '../folder-snapshot/FolderSnapshot';

/** The most a task's copy takes. */
const COPY_LIMITS: CopyLimits = { files: MAX_COPY_FILES, bytes: MAX_COPY_BYTES };

/** Why a file of the floor cannot be written: another program holds it, or the person's account may not write it. */
type WriteBlock = 'locked' | 'refused';

const baseSchema = z.object({
  source: z.string(),
  manifest: z.record(
    z.string(),
    z.object({ hash: z.string(), size: z.number(), mtimeMs: z.number() }),
  ),
  leftOut: z.array(z.string()).optional(),
});

type Base = {
  readonly source: string;
  readonly manifest: Manifest;
  readonly leftOut?: readonly string[];
};

/** A file to write to the floor: the task's version as it is, or a merged text. */
type Write = { readonly path: string; readonly text?: string };

/**
 * Task copies under the office's data folder, in `copy` of the task's folder on its floor: the copy in `files`, the
 * base's stamps in `base.json` and the base's text files, by hash, in `base`. Files are cloned where the file system
 * can (copy-on-write), and the folders a copy links to are symbolic links, or directory junctions on Windows, which
 * need no rights.
 */
@Injectable()
export class NodeTaskCopies implements TaskCopies {
  protected readonly limits: CopyLimits = COPY_LIMITS;
  protected readonly platform: NodeJS.Platform = process.platform;
  constructor(
    private readonly folder: OfficeDataFolder,
    private readonly snapshot: FolderSnapshot,
    private readonly errors: FileSystemErrors,
    private readonly taskCopyMerge: TaskCopyMerge,
    private readonly files: Files,
    private readonly accessRefusalCheck: AccessRefusalCheck,
    private readonly folderAccess: FolderAccess,
    private readonly ids: StoredIds,
  ) {}

  async create(
    place: TaskPlace,
    source: string,
    options: CopyOptions = {},
  ): Promise<Result<TaskCopy, WorkspaceFailure | CopyTooLargeFailure | FolderAccessFailure>> {
    if (!this.ids.isSafePlace(place))
      return Fail(new WorkspaceFailure('That task cannot have a copy.'));
    const folder = this.folder.floorPath(place.floorId, 'tasks', place.taskId, 'copy');
    const [copy, failure] = await this.snapshot.attempt('The task’s copy could not be made', () =>
      this.copy(place.taskId, resolve(source), folder, options),
    );
    if (!failure) return Ok(copy);
    await this.snapshot.attempt('', async () =>
      Ok(await rm(folder, { recursive: true, force: true })),
    );
    return Fail(failure);
  }

  changes(copy: TaskCopy): Promise<Result<readonly TaskArtifact[], WorkspaceFailure>> {
    return this.snapshot.attempt('The task’s changes could not be read', async () => {
      const base = await this.base(copy);
      const now = await this.snapshot.stamp(
        copy.path,
        await this.snapshot.walk(copy.path),
        base.manifest,
      );
      return Ok(
        this.taskCopyMerge.changesOf(
          this.snapshot.hashesOf(base.manifest),
          this.snapshot.hashesOf(now),
          base.leftOut,
        ),
      );
    });
  }

  atBase(copy: TaskCopy, path: string): Promise<Result<FileContent | undefined, WorkspaceFailure>> {
    return this.snapshot.attempt('The file as the task began could not be read', async () => {
      const stamp = (await this.base(copy)).manifest[path];
      if (!stamp) return Ok(undefined);
      const store = this.store(copy);
      if (!store.has(stamp.hash)) return Ok({ kind: 'tooLarge', size: stamp.size });
      return Ok(this.files.contentOf(new Uint8Array(await store.read(stamp.hash)), stamp.size));
    });
  }

  accept(
    copy: TaskCopy,
    picks: Readonly<Record<string, ConflictPick>>,
  ): Promise<Result<AcceptReport, WorkspaceFailure>> {
    return this.snapshot.attempt('The task’s changes could not be accepted', async () => {
      const base = await this.base(copy);
      const baseHashes = this.snapshot.hashesOf(base.manifest);
      // What was left out of the copy stays in the floor as it is: never deleted or overwritten.
      const copyHashes = this.withoutLeftOut(
        this.snapshot.hashesOf(
          await this.snapshot.stamp(copy.path, await this.snapshot.walk(copy.path), base.manifest),
        ),
        base.leftOut ?? [],
      );
      const touched = this.taskCopyMerge
        .changesOf(baseHashes, copyHashes)
        .map((change) => change.path);
      const floorHashes = await this.hashesAt(base.source, touched);
      const plan = this.taskCopyMerge.planAccept(baseHashes, copyHashes, floorHashes);
      const writes: Write[] = plan.take.map((path) => ({ path }));
      const conflicts: CopyConflict[] = [];
      for (const path of plan.merge) {
        const sides = {
          base: await this.baseText(copy, base.manifest, path),
          floor: await this.textAt(base.source, path, floorHashes[path]),
          copy: await this.textAt(copy.path, path, copyHashes[path]),
        };
        const outcome = this.taskCopyMerge.mergeFile(sides, picks[path]);
        if (outcome.kind === 'conflict') conflicts.push({ path, kind: outcome.conflict });
        if (outcome.kind === 'take') writes.push({ path });
        if (outcome.kind === 'write') writes.push({ path, text: outcome.text });
      }
      const blocked: Record<WriteBlock, string[]> = { locked: [], refused: [] };
      for (const { path } of writes) {
        const block = await this.blockOn(this.snapshot.onDisk(base.source, path));
        if (block) blocked[block].push(path);
      }
      if (conflicts.length > 0 || blocked.locked.length > 0 || blocked.refused.length > 0) {
        return Ok(await this.report(base.source, conflicts, blocked, 0));
      }
      // A file that turns out locked or refused only now is reported, and the others are still written: accepting again
      // finds those already as the task left them.
      const failed: Record<WriteBlock, string[]> = { locked: [], refused: [] };
      for (const write of writes) {
        try {
          await this.writeBack(copy.path, base.source, write, copyHashes[write.path]);
        } catch (error) {
          const block = this.blockOf(this.errors.codeOf(error));
          if (!block) throw error;
          failed[block].push(write.path);
        }
      }
      const written = writes.length - failed.locked.length - failed.refused.length;
      return Ok(await this.report(base.source, [], failed, written));
    });
  }

  remove(copy: TaskCopy): Promise<Result<void, WorkspaceFailure>> {
    // Links are removed, never followed: the floor's linked folders stay.
    return this.snapshot.attempt('The task’s copy could not be removed', async () =>
      Ok(await rm(dirname(copy.path), { recursive: true, force: true, maxRetries: 2 })),
    );
  }

  /**
   * Copies the folder; a path the office may not read is refused, and the copy fails listing every one of them, unless
   * the person chose to leave them out.
   */
  private async copy(
    taskId: string,
    source: string,
    folder: string,
    { leaveOut = false }: CopyOptions,
  ): Promise<Result<TaskCopy, CopyTooLargeFailure | FolderAccessFailure>> {
    const [scan, tooLarge] = await this.snapshot.scan(source, this.limits);
    if (tooLarge) return Fail(tooLarge);
    const refused: AccessRefusal[] = [...scan.refused];
    await rm(folder, { recursive: true, force: true });
    const path = join(folder, 'files');
    await mkdir(path, { recursive: true });
    for (const each of scan.folders)
      await mkdir(this.snapshot.onDisk(path, each), { recursive: true });
    for (const file of scan.files) {
      if (file.link !== undefined) {
        await symlink(file.link, this.snapshot.onDisk(path, file.path));
        continue;
      }
      const from = this.snapshot.onDisk(source, file.path);
      try {
        await copyFile(from, this.snapshot.onDisk(path, file.path), constants.COPYFILE_FICLONE);
      } catch (error) {
        // The copy is written in the office's own folder: a refusal there is not the floor's, and fails the copy.
        if (
          !this.accessRefusalCheck.isAccessRefused(this.errors.codeOf(error)) ||
          (await this.readable(from))
        )
          throw error;
        refused.push({
          path: file.path,
          at: from,
          operation: 'read',
          code: this.errors.codeOf(error),
        });
      }
    }
    if (refused.length > 0 && !leaveOut) {
      return Fail(
        new FolderAccessFailure(source, refused, this.folderAccess.accessSystemOf(this.platform)),
      );
    }
    const kind = this.platform === 'win32' ? 'junction' : 'dir';
    for (const each of scan.linked)
      await symlink(this.snapshot.onDisk(source, each), this.snapshot.onDisk(path, each), kind);
    const manifest = await this.snapshot.stamp(path, await this.snapshot.walk(path));
    const store = new ContentStore(join(folder, 'base'));
    // Text files the viewer can show are kept as they began: what a diff and a three-way merge start from.
    for (const [file, stamp] of Object.entries(manifest)) {
      if (stamp.size <= MAX_READ_BYTES && !stamp.hash.startsWith('link:'))
        await store.put(this.snapshot.onDisk(path, file), stamp.hash);
    }
    const leftOut = refused.map((each) => each.path);
    await writeFile(
      join(folder, 'base.json'),
      JSON.stringify({ source, manifest, ...(leftOut.length > 0 ? { leftOut } : {}) }),
    );
    return Ok({ taskId, source, path, ...(leftOut.length > 0 ? { leftOut } : {}) });
  }

  /**
   * What accepting did: with the files the account may not write, and the fix for them, when there are any. A path that
   * is a link, or leads outside the floor through one, gets no fix: the command would hand over whatever it leads to.
   */
  private async report(
    source: string,
    conflicts: readonly CopyConflict[],
    { locked, refused }: Readonly<Record<WriteBlock, readonly string[]>>,
    written: number,
  ): Promise<AcceptReport> {
    if (refused.length === 0) return { conflicts, locked, written };
    const system = this.folderAccess.accessSystemOf(this.platform);
    const paths = refused.map((path) => this.snapshot.onDisk(source, path));
    const {
      fix: _forThePaths,
      shared: _sharedByThem,
      ...withoutFix
    } = this.folderAccess.folderAccessQuestion(source, paths, system);
    const fixed = this.folderAccess.accessFixOf(system, await this.fixTargets(source, paths));
    return { conflicts, locked, written, refused: { ...withoutFix, ...fixed } };
  }

  /** Why a floor's file about to be written cannot be, if it cannot: tried by opening it for writing. */
  private async blockOn(file: string): Promise<WriteBlock | undefined> {
    return open(file, 'r+').then(
      (handle) => handle.close().then(() => undefined),
      (error: unknown) => this.blockOf(this.errors.codeOf(error)),
    );
  }

  /**
   * What an error writing a file says: another program holds it (EBUSY; EPERM on Windows, where a held file answers
   * so), or the account may not write it (EACCES; EPERM elsewhere).
   */
  private blockOf(code: string): WriteBlock | undefined {
    if (code === 'EBUSY') return 'locked';
    if (code === 'EPERM') return this.platform === 'win32' ? 'locked' : 'refused';
    return code === 'EACCES' ? 'refused' : undefined;
  }

  private async base(copy: TaskCopy): Promise<Base> {
    return baseSchema.parse(
      JSON.parse(await readFile(join(dirname(copy.path), 'base.json'), 'utf8')),
    );
  }

  private store(copy: TaskCopy): ContentStore {
    return new ContentStore(join(dirname(copy.path), 'base'));
  }

  private async baseText(copy: TaskCopy, manifest: Manifest, path: string): Promise<MergeSide> {
    const stamp = manifest[path];
    if (!stamp) return undefined;
    const store = this.store(copy);
    return store.has(stamp.hash) ? this.textOf(await store.read(stamp.hash)) : null;
  }

  /** The hashes but those of paths left out of the copy. */
  private withoutLeftOut(hashes: Hashes, leftOut: readonly string[]): Hashes {
    return Object.fromEntries(
      Object.entries(hashes).filter(([path]) => !this.taskCopyMerge.isLeftOut(path, leftOut)),
    );
  }

  /**
   * What a fix gives the person for paths they may not write, every one of them: each path, or for one not there yet
   * the nearest folder above it that is, or past the listed limit the folder they share. None when a path, or what the
   * fix names, is a link, leads out of the folder through one, or cannot be followed: the fix would hand over what it
   * leads to.
   */
  private async fixTargets(root: string, paths: readonly string[]): Promise<FixPaths> {
    const top = await realpath(root);
    const targets: string[] = [];
    for (const path of paths) targets.push(await this.nearestThere(path));
    const named = this.folderAccess.fixPathsFor(root, targets);
    for (const target of new Set([...targets, ...named.paths])) {
      if (!(await this.insideThrough(top, target))) return { paths: [] };
    }
    return named;
  }

  /**
   * Whether a path is no link and its real place is inside a folder; not when it cannot be followed (a link to
   * nowhere).
   */
  private async insideThrough(top: string, path: string): Promise<boolean> {
    try {
      const from = relative(top, await realpath(path));
      return !(await lstat(path)).isSymbolicLink() && !from.startsWith('..') && !isAbsolute(from);
    } catch {
      return false;
    }
  }

  /** The path, or the nearest folder above it that is there, for one not made yet. */
  private async nearestThere(path: string): Promise<string> {
    for (let at = path; ; at = dirname(at)) {
      if (
        await lstat(at).then(
          () => true,
          () => false,
        )
      )
        return at;
    }
  }

  /** Whether the office may read a file. */
  private async readable(file: string): Promise<boolean> {
    return access(file, constants.R_OK).then(
      () => true,
      () => false,
    );
  }

  /** The hashes of the files at some paths of a folder, those it has. */
  private async hashesAt(root: string, paths: readonly string[]): Promise<Hashes> {
    const hashes: Record<string, string> = {};
    for (const path of paths) {
      const info = await lstat(this.snapshot.onDisk(root, path)).catch(() => undefined);
      if (!info) continue;
      hashes[path] = info.isSymbolicLink()
        ? `link:${await readlink(this.snapshot.onDisk(root, path))}`
        : await this.snapshot.hashOf(root, { path, size: info.size, mtimeMs: info.mtimeMs });
    }
    return hashes;
  }

  /** A file's text to merge: undefined when it has none, `null` when it is a link, too large, binary or not UTF-8. */
  private async textAt(root: string, path: string, hash: string | undefined): Promise<MergeSide> {
    if (hash === undefined) return undefined;
    if (hash.startsWith('link:')) return null;
    const bytes = await readFile(this.snapshot.onDisk(root, path));
    return bytes.length > MAX_READ_BYTES ? null : this.textOf(bytes);
  }

  private textOf(bytes: Buffer): string | null {
    if (this.files.isBinary(bytes)) return null;
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return null;
    }
  }

  /**
   * Writes one of the task's files to the floor: its merged text, or its version as it is (deleted when it deleted it).
   */
  private async writeBack(
    copyRoot: string,
    floorRoot: string,
    write: Write,
    hash: string | undefined,
  ): Promise<void> {
    const target = this.snapshot.onDisk(floorRoot, write.path);
    if (write.text !== undefined) {
      await writeFile(target, write.text);
      return;
    }
    await rm(target, { force: true });
    if (hash === undefined) return;
    await mkdir(dirname(target), { recursive: true });
    if (hash.startsWith('link:'))
      await symlink(await readlink(this.snapshot.onDisk(copyRoot, write.path)), target);
    else
      await copyFile(
        this.snapshot.onDisk(copyRoot, write.path),
        target,
        constants.COPYFILE_FICLONE,
      );
  }
}
