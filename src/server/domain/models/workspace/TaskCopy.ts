import { Failure } from '@jsfsi-core/ts-crossplatform';
import type { FolderAccessQuestion } from '#shared/kernel/FolderAccess';
import type { ConflictKind, ConflictPick } from '#shared/kernel/Review';

import type { TaskArtifact } from '../files/Files';
import { mergeLines } from './LineMerge';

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

/** Whether a path is one of the paths left out of a copy, or inside one; "" leaves out the whole folder. */
export function isLeftOut(path: string, leftOut: readonly string[]): boolean {
  return leftOut.some((each) => each === '' || path === each || path.startsWith(`${each}/`));
}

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

/** What the task changed of its base, by path, in path order; nothing at a path left out of its copy. */
export function changesOf(base: Hashes, now: Hashes, leftOut: readonly string[] = []): TaskArtifact[] {
  const paths = [...new Set([...Object.keys(base), ...Object.keys(now)])]
    .filter((path) => !isLeftOut(path, leftOut))
    .sort();
  return paths.flatMap((path): TaskArtifact[] => {
    const before = base[path];
    const after = now[path];
    if (before === after) return [];
    if (before === undefined) return [{ path, change: 'new' }];
    return [{ path, change: after === undefined ? 'deleted' : 'changed' }];
  });
}

/** The files the task changed, as the floor holds them now: which the floor kept as they were and which it changed too. */
export type AcceptPlan = { readonly take: readonly string[]; readonly merge: readonly string[] };

/**
 * How the task's changes go back to the floor: a file the floor still has as the base had it takes the task's version; a
 * file both changed must be merged; a file the floor already has as the task left it needs nothing.
 */
export function planAccept(base: Hashes, copy: Hashes, floor: Hashes): AcceptPlan {
  const take: string[] = [];
  const merge: string[] = [];
  for (const { path } of changesOf(base, copy)) {
    if (floor[path] === copy[path]) continue;
    if (floor[path] === base[path]) take.push(path);
    else merge.push(path);
  }
  return { take, merge };
}

export type { ConflictKind, ConflictPick } from '#shared/kernel/Review';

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

/**
 * A file both the task and the floor changed: the user's pick when there is one; else merged line by line, which needs all
 * three sides as text (a file both sides added merges from an empty base); a deletion against a change is a conflict.
 */
export function mergeFile(
  sides: { readonly base: MergeSide; readonly floor: MergeSide; readonly copy: MergeSide },
  pick: ConflictPick | undefined,
): MergeOutcome {
  if (pick) return { kind: pick === 'task' ? 'take' : 'keep' };
  const { base, floor, copy } = sides;
  if (floor === undefined || copy === undefined) return { kind: 'conflict', conflict: 'deleted' };
  if (base === null || floor === null || copy === null) return { kind: 'conflict', conflict: 'whole' };
  const merged = mergeLines(base ?? '', floor, copy);
  return merged === undefined ? { kind: 'conflict', conflict: 'lines' } : { kind: 'write', text: merged };
}
