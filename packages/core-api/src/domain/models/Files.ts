import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HostPlatform } from '../ports/HostPlatform';
import { InvalidPathFailure } from './InvalidPathFailure';

/** The most entries a folder listing shows. */
export const MAX_ENTRIES = 2000;

/** The most of a file the viewer reads. */
export const MAX_READ_BYTES = 512 * 1024;

/** The most files a task's Files tab lists. */
export const MAX_ARTIFACTS = 500;

/** The workspace id of the floor's own folder; a task's worktree or copy goes by the task's id. */
export const FLOOR_WORKSPACE = 'floor';

/** How far into a file the office looks for a zero byte, which marks it as binary. */
const BINARY_PROBE = 8000;

export type Workspace = {
  readonly id: string;
  readonly kind: 'floor' | 'worktree' | 'copy';
  readonly name: string;
  readonly path: string;
  readonly branch?: string;
};

export type FileEntry = {
  readonly name: string;
  /** From the workspace's top, with "/" between folders. */
  readonly path: string;
  readonly kind: 'file' | 'folder';
  readonly size?: number;
};

export type Listing = { readonly entries: readonly FileEntry[]; readonly truncated: boolean };

export type FileContent =
  | { readonly kind: 'text'; readonly text: string; readonly size: number }
  | { readonly kind: 'binary'; readonly size: number }
  | { readonly kind: 'tooLarge'; readonly size: number };

/** What is at a path itself, links not followed: a plain file, a link, or anything else (a folder). */
export type EntryKind = 'file' | 'link' | 'other';

/**
 * A file opened once, to be sent as it is: everything read from it comes from the file that was opened, never from its
 * path again. Whoever opens it closes it.
 */
export type RawFile = {
  /** The file's path as it is on disk, relative to the workspace's top, links followed. */
  readonly path: string;
  readonly size: number;
  readonly modifiedAt: Date;
  /** The bytes from `start` to `end`, both included. */
  read(start: number, end: number): AsyncIterable<Uint8Array>;
  close(): Promise<void>;
};

export type ChangeKind = 'modified' | 'added' | 'deleted' | 'untracked' | 'renamed';

export type FileChange = {
  readonly path: string;
  readonly change: ChangeKind;
  /** The old path of a rename or a copy. */
  readonly from?: string;
};

export type FileDiff =
  | { readonly kind: 'text'; readonly before: string; readonly after: string }
  | { readonly kind: 'binary' }
  | { readonly kind: 'tooLarge' }
  | { readonly kind: 'none' };

export type ArtifactChange = 'new' | 'changed' | 'deleted';

export type TaskArtifact = { readonly path: string; readonly change: ArtifactChange };

/** What a task made or changed, and the workspace its files open in: none once its worktree is gone. */
export type TaskArtifacts = {
  readonly workspaceId?: string;
  readonly files: readonly TaskArtifact[];
  readonly truncated: boolean;
  /** The list could not be read (git or the copy failed): it is empty, and says nothing about what the work changed. */
  readonly known?: false;
};
const STATUS_CHANGE: Readonly<Record<string, ChangeKind>> = {
  M: 'modified',
  T: 'modified',
  A: 'added',
  D: 'deleted',
  R: 'renamed',
  C: 'added',
  U: 'modified',
};

/** Paths, listings, contents and diffs of the files a floor and its tasks work on. */
@Injectable()
export class Files {
  constructor(private readonly host: HostPlatform) {}

  /**
   * A path inside a workspace, as the office keeps it: "/" between folders, no leading or trailing slash, "" for the top.
   * Absolute paths, drive letters, colons in a name (on Windows) and ".." are refused, so a path never leaves its workspace by its spelling.
   */
  relativePath(raw: string | undefined): Result<string, InvalidPathFailure> {
    const text = (raw ?? '').replaceAll('\\', '/');
    const windows = this.host.isWindows();
    if (text.includes('\0') || text.startsWith('/') || (windows && /^[a-zA-Z]:/.test(text)))
      return Fail(new InvalidPathFailure(text));
    const segments = text.split('/').filter((segment) => segment !== '' && segment !== '.');
    if (segments.includes('..')) return Fail(new InvalidPathFailure(text));
    // On Windows a colon in a name is a drive or, on NTFS, a data stream (`name:stream`): both reach what the name does not
    // show. Elsewhere it is an ordinary character (`a:b.txt`).
    if (windows && segments.some((segment) => segment.includes(':')))
      return Fail(new InvalidPathFailure(text));
    return Ok(segments.join('/'));
  }

  /** Joins a folder's path and a name inside it. */
  childPath(folder: string, name: string): string {
    return folder ? `${folder}/${name}` : name;
  }

  /** Folders first, then files, each by name. */
  sortEntries(entries: readonly FileEntry[]): FileEntry[] {
    return [...entries].sort((a, b) =>
      a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'folder' ? -1 : 1,
    );
  }

  /** A file with a zero byte near its start is binary. */
  isBinary(bytes: Uint8Array): boolean {
    return bytes.subarray(0, BINARY_PROBE).includes(0);
  }

  /** How the viewer gets a file: its text, or why not. `size` is the whole file's, even when only part was read. */
  contentOf(bytes: Uint8Array, size: number): FileContent {
    if (size > MAX_READ_BYTES) return { kind: 'tooLarge', size };
    if (this.isBinary(bytes)) return { kind: 'binary', size };
    return { kind: 'text', text: new TextDecoder().decode(bytes), size };
  }

  /** A file's change, from its text before and after: what the viewer draws as a diff. */
  diffOf(before: FileContent | undefined, after: FileContent | undefined): FileDiff {
    if (before?.kind === 'binary' || after?.kind === 'binary') return { kind: 'binary' };
    if (before?.kind === 'tooLarge' || after?.kind === 'tooLarge') return { kind: 'tooLarge' };
    const old = before?.text ?? '';
    const next = after?.text ?? '';
    return old === next ? { kind: 'none' } : { kind: 'text', before: old, after: next };
  }

  /** `git status --porcelain=v1 -z`: each changed file and how, a rename by its new name. */
  parseStatus(output: string): FileChange[] {
    const fields = output.split('\0');
    const changes: FileChange[] = [];
    for (let index = 0; index < fields.length; index += 1) {
      const field = fields[index]!;
      if (field.length < 4) continue;
      const code = field.slice(0, 2);
      const path = field.slice(3);
      if (code === '??') {
        changes.push({ path, change: 'untracked' });
        continue;
      }
      const letter = code[0] === ' ' ? code[1]! : code[0]!;
      const change = STATUS_CHANGE[letter] ?? 'modified';
      // A rename or a copy is followed by its old name.
      if (letter === 'R' || letter === 'C') {
        index += 1;
        changes.push({ path, change, from: fields[index]! });
        continue;
      }
      changes.push({ path, change });
    }
    return changes;
  }

  /** `git diff --name-status -z`: each file a task changed, as new, changed or deleted; a rename is the new name, new. */
  parseNameStatus(output: string): TaskArtifact[] {
    const fields = output.split('\0').filter((field) => field.length > 0);
    const artifacts: TaskArtifact[] = [];
    for (let index = 0; index < fields.length; index += 2) {
      const letter = fields[index]![0]!;
      if (letter === 'R' || letter === 'C') index += 1;
      const path = fields[index + 1];
      if (path === undefined) break;
      artifacts.push({
        path,
        change: letter === 'D' ? 'deleted' : letter === 'M' || letter === 'T' ? 'changed' : 'new',
      });
    }
    return artifacts;
  }
}
