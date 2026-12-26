import type { Result } from '@jsfsi-core/ts-crossplatform';
import type { FileExistsFailure } from '../models/FileExistsFailure';
import type { FileNotFoundFailure } from '../models/FileNotFoundFailure';
import type { FileNotReadableFailure } from '../models/FileNotReadableFailure';
import type { EntryKind, FileContent, Listing, RawFile } from '../models/Files';
import type { InvalidPathFailure } from '../models/InvalidPathFailure';

export type FileFailure = InvalidPathFailure | FileNotFoundFailure | FileNotReadableFailure;

export type FileChangeFailure = FileFailure | FileExistsFailure;

/** The files of a workspace on disk. Every path is relative to the workspace's top and never leads out of it. */
export abstract class WorkspaceFiles {
  /** A folder's entries, folders first; ".git" is left out. */
  abstract list(root: string, path: string): Promise<Result<Listing, FileFailure>>;
  /** A file's text, or why the viewer cannot show it as text. */
  abstract read(root: string, path: string): Promise<Result<FileContent, FileFailure>>;
  /** A file's path as it is on disk, relative to the workspace's top, once it is known to be a file inside it. */
  abstract resolve(root: string, path: string): Promise<Result<string, FileFailure>>;
  /**
   * A file opened once to be sent as it is. The path is resolved, the file opened without following a link at its end,
   * and what was opened checked to be the file at that place in the workspace; what is read comes from what was opened.
   */
  abstract openRaw(root: string, path: string): Promise<Result<RawFile, FileFailure>>;
  /** A new empty file, or a folder, in a folder that is there; nothing may be at the path yet. */
  abstract create(
    root: string,
    path: string,
    kind: 'file' | 'folder',
  ): Promise<Result<void, FileChangeFailure>>;
  /** A file's new text, for a file that is there. */
  abstract write(root: string, path: string, text: string): Promise<Result<void, FileFailure>>;
  /** A file or folder moved to a path where nothing is yet, in a folder that is there. */
  abstract move(root: string, from: string, to: string): Promise<Result<void, FileChangeFailure>>;
  /** A file, or a folder with all it holds, gone. */
  abstract remove(root: string, path: string): Promise<Result<void, FileFailure>>;
  /** What is at the path itself, a link not followed; its folder must be inside the workspace. */
  abstract entryKind(root: string, path: string): Promise<Result<EntryKind, FileFailure>>;
  /** A plain file or a link removed by itself: never what a link points to, never a folder, never recursively. */
  abstract unlink(root: string, path: string): Promise<Result<void, FileFailure>>;
  /** A folder removed if it is empty, and whether it was: one with something in it, or a link to one, stays. */
  abstract removeEmptyFolder(root: string, path: string): Promise<Result<boolean, FileFailure>>;
  /**
   * Files whose path holds every word of a search, ignoring case, the shortest paths first: what the search box finds.
   * ".git" and "node_modules" are left out.
   */
  abstract find(
    root: string,
    words: readonly string[],
    limit: number,
  ): Promise<
    Result<{ readonly paths: readonly string[]; readonly truncated: boolean }, FileFailure>
  >;
  /** Files changed after a moment, newest first: what a task on a folder without git made. */
  abstract changedSince(
    root: string,
    since: string,
    limit: number,
  ): Promise<
    Result<{ readonly paths: readonly string[]; readonly truncated: boolean }, FileFailure>
  >;
}
