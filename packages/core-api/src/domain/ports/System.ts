import type { AccessSystem } from '@cubo/contract/kernel/FolderAccess';
import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { IdKind } from '../models/IdKind';
import type { StorageFailure } from '../models/StorageFailure';
import type { FloorGit } from '../models/Worktree';

export abstract class Clock {
  abstract now(): string;
}

export abstract class IdGenerator {
  abstract newId(kind: IdKind): string;
}

/** What the person's account may do with a folder: nothing (it is not one, or not there), open it, or also write in it. */
export type FolderAccessLevel = 'missing' | 'unreadable' | 'readOnly' | 'full';

export abstract class FolderInspector {
  /** The system the office runs on, for the fix it tells when a folder may not be opened. */
  abstract readonly system: AccessSystem;
  abstract access(path: string): Promise<FolderAccessLevel>;
  /** The folder as a git floor, when it is the top of a repository. */
  abstract repository(path: string): Promise<FloorGit | undefined>;
}

/** Deletes folders from disk, for a floor the user closes and asks to delete. */
export abstract class FolderRemover {
  /** Whether the path is a link (a symbolic link or a junction), which the office never deletes through. */
  abstract isLink(path: string): Promise<boolean>;
  /** Deletes the folder and everything in it; a folder that is not there is fine. */
  abstract remove(path: string): Promise<Result<void, StorageFailure>>;
}

/** How the office deletes a floor's folder: with what, and the folders it guards (the user's home and its own data). */

/** A short, stable fingerprint of a text, to tell whether it changed without keeping it. */
export abstract class TextDigest {
  abstract digest(text: string): string;
}
