import type { FolderAccessQuestion } from '@cubo/contract/kernel/FolderAccess';
import type { ConflictKind } from '@cubo/contract/kernel/Review';
import { Failure } from '@jsfsi-core/ts-crossplatform';

/**
 * A task's own copy of a floor without git, in the office's data folder: it works there while the floor stays as it was,
 * and its changes go back to the floor once the user accepts them.
 */
export type TaskCopy = {
  readonly taskId: string;
  readonly source: string;
  readonly path: string;
  /** Paths of the floor the office could not read, left out of the copy at the person's word; never written back. */
  readonly leftOut?: readonly string[];
};
/**
 * Folders a copy links to instead of copying, at any depth: installed packages, caches and build output, which are large,
 * made by tools and shared with the floor. They are never part of the task's changes.
 */
export const LINKED_FOLDERS: readonly string[] = [
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.gradle',
  '.next',
  '.turbo',
  'dist',
  'build',
  'target',
  'coverage',
];

/** Folders a copy leaves out altogether: another project's own history. */
export const LEFT_OUT_FOLDERS: readonly string[] = ['.git'];

/** The most files a copy takes: a larger folder works in place. */
export const MAX_COPY_FILES = 50_000;

/** The most bytes a copy takes, linked folders aside: a larger folder works in place. */
export const MAX_COPY_BYTES = 2 * 1024 * 1024 * 1024;

export type CopyLimits = { readonly files: number; readonly bytes: number };

/** The folder holds more than a copy takes: the task works in place. */
export class CopyTooLargeFailure extends Failure {
  constructor(
    public readonly files: number,
    public readonly bytes: number,
  ) {
    super();
  }
}

/** Each file's content hash, by its path in the folder with "/" between folders. */
export type Hashes = Readonly<Record<string, string>>;
/** The files the task changed, as the floor holds them now: which the floor kept as they were and which it changed too. */
export type AcceptPlan = { readonly take: readonly string[]; readonly merge: readonly string[] };
export type { ConflictKind, ConflictPick } from '@cubo/contract/kernel/Review';

export type CopyConflict = { readonly path: string; readonly kind: ConflictKind };

/**
 * What accepting a copy did: nothing while files conflict, are locked or may not be written, else how many files it wrote
 * to the floor. `refused` lists the files the person's account may not write, with the fix for them.
 */
export type AcceptReport = {
  readonly conflicts: readonly CopyConflict[];
  readonly locked: readonly string[];
  readonly refused?: FolderAccessQuestion;
  readonly written: number;
};

/** A side of a file to merge: its text, `null` when it is not text (or was not kept), undefined when it has no such file. */
export type MergeSide = string | null | undefined;

export type MergeOutcome =
  | { readonly kind: 'take' }
  | { readonly kind: 'keep' }
  | { readonly kind: 'write'; readonly text: string }
  | { readonly kind: 'conflict'; readonly conflict: ConflictKind };
