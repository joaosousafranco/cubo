import type { Result } from '@jsfsi-core/ts-crossplatform';
import type { FileContent, Listing } from '../models/files/Files';
import type { FileExistsFailure } from '../models/files/failures/FileExistsFailure';
import type { FileNotFoundFailure } from '../models/files/failures/FileNotFoundFailure';
import type { FileNotReadableFailure } from '../models/files/failures/FileNotReadableFailure';
import type { InvalidPathFailure } from '../models/files/failures/InvalidPathFailure';

export type FileFailure = InvalidPathFailure | FileNotFoundFailure | FileNotReadableFailure;

export type FileChangeFailure = FileFailure | FileExistsFailure;

/** The files of a workspace on disk. Every path is relative to the workspace's top and never leads out of it. */
export type WorkspaceFiles = {
  /** A folder's entries, folders first; ".git" is left out. */
  list(root: string, path: string): Promise<Result<Listing, FileFailure>>;
  /** A file's text, or why the viewer cannot show it as text. */
  read(root: string, path: string): Promise<Result<FileContent, FileFailure>>;
  /** A file's path as it is on disk, relative to the workspace's top, once it is known to be a file inside it. */
  resolve(root: string, path: string): Promise<Result<string, FileFailure>>;
  /** A new empty file, or a folder, in a folder that is there; nothing may be at the path yet. */
  create(root: string, path: string, kind: 'file' | 'folder'): Promise<Result<void, FileChangeFailure>>;
  /** A file's new text, for a file that is there. */
  write(root: string, path: string, text: string): Promise<Result<void, FileFailure>>;
  /** A file or folder moved to a path where nothing is yet, in a folder that is there. */
  move(root: string, from: string, to: string): Promise<Result<void, FileChangeFailure>>;
  /** A file, or a folder with all it holds, gone. */
  remove(root: string, path: string): Promise<Result<void, FileFailure>>;
  /**
   * Files whose path holds every word of a search, ignoring case, the shortest paths first: what the search box finds.
   * ".git" and "node_modules" are left out.
   */
  find(
    root: string,
    words: readonly string[],
    limit: number,
  ): Promise<Result<{ readonly paths: readonly string[]; readonly truncated: boolean }, FileFailure>>;
  /** Files changed after a moment, newest first: what a task on a folder without git made. */
  changedSince(
    root: string,
    since: string,
    limit: number,
  ): Promise<Result<{ readonly paths: readonly string[]; readonly truncated: boolean }, FileFailure>>;
};
