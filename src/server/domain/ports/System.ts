import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { AccessSystem } from '#shared/kernel/FolderAccess';

import type { StorageFailure } from '../models/shared/failures/StorageFailure';
import type { FloorGit } from '../models/workspace/Worktree';

export type Clock = {
  now(): string;
};

export type IdGenerator = {
  newId(): string;
};

/** What the person's account may do with a folder: nothing (it is not one, or not there), open it, or also write in it. */
export type FolderAccessLevel = 'missing' | 'unreadable' | 'readOnly' | 'full';

export type FolderInspector = {
  /** The system the office runs on, for the fix it tells when a folder may not be opened. */
  readonly system: AccessSystem;
  access(path: string): Promise<FolderAccessLevel>;
  /** The folder as a git floor, when it is the top of a repository. */
  repository(path: string): Promise<FloorGit | undefined>;
};

/** Deletes folders from disk, for a floor the user closes and asks to delete. */
export type FolderRemover = {
  /** Whether the path is a link (a symbolic link or a junction), which the office never deletes through. */
  isLink(path: string): Promise<boolean>;
  /** Deletes the folder and everything in it; a folder that is not there is fine. */
  remove(path: string): Promise<Result<void, StorageFailure>>;
};

/** How the office deletes a floor's folder: with what, and the folders it guards (the user's home and its own data). */
export type FolderRemoval = { readonly folders: FolderRemover; readonly home: string; readonly officeData: string };
