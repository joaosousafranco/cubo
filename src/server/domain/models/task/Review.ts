import type { FolderAccessQuestion } from '#shared/kernel/FolderAccess';
import type { DeliveryReport, TaskOutcome } from '#shared/kernel/Review';

import { CopyBlockedFailure } from '../workspace/CopyBlockedFailure';
import type { AcceptReport, CopyConflict } from '../workspace/TaskCopy';
import type { Task } from './Task';

export type { TaskOutcome } from '#shared/kernel/Review';

/** A check rule the office ran on the work: its command, whether it passed, and the end of what it printed. */
export type CheckRun = {
  readonly title: string;
  readonly command: string;
  readonly passed: boolean;
  readonly output: string;
};

/** A finished turn as a packet: the lead's summary and the checks the office ran. The changes are read when shown. */
export type TaskReview = {
  readonly since: string;
  readonly summary: string;
  readonly checks: readonly CheckRun[];
  /** Accepting a task's copy found files the floor changed too that the user must pick a version of. */
  readonly conflicts?: readonly CopyConflict[];
  /** Accepting a task's copy found files another program holds. */
  readonly locked?: readonly string[];
  /** Accepting a task's copy found files the person's account may not write, with the fix for them. */
  readonly refused?: FolderAccessQuestion;
};

/**
 * A pull request the office follows: since when, its address once the lead named it, and what the lead last reported of
 * it.
 */
export type Following = { readonly since: string; readonly url?: string; readonly report?: DeliveryReport };

/**
 * How a followed pull request ends, if it has: delivered once merged (its lead said so, or its branch reached the base)
 * and its next run is green or was never reported; dropped when its lead reported it closed.
 */
export function followingOutcome(following: Following, branchMerged: boolean): TaskOutcome | undefined {
  const report = following.report;
  if (report?.state === 'closed') return 'dropped';
  const merged = branchMerged || report?.state === 'merged';
  const nextRun = report?.nextRun;
  return merged && (nextRun === undefined || nextRun === 'green') ? 'delivered' : undefined;
}

/**
 * Whether a packet finishes without the user: its task finishes on its own, it rests with nothing open (no question for
 * the user, no permission asked, no pull request followed) and every check passed. One attempt of a race waits for the
 * user to keep one.
 */
export function finishesOnItsOwn(task: Task): boolean {
  return (
    task.finishOnItsOwn === true &&
    task.status === 'idle' &&
    task.review?.checks.every((check) => check.passed) === true &&
    (task.needsReply ?? []).length === 0 &&
    !task.pendingPermission &&
    !task.following &&
    !task.race
  );
}

/** How much of a check's output a packet keeps: the end, where the failures are. */
export const MAX_CHECK_OUTPUT = 2000;

export function outputTail(output: string): string {
  const text = output.trim();
  return text.length > MAX_CHECK_OUTPUT ? `…${text.slice(-MAX_CHECK_OUTPUT)}` : text;
}

const PULL_REQUEST = /https?:\/\/[^\s<>()"'`]+?\/(?:pull|pulls|merge_requests|pull-requests)\/\d+/i;

/** The address of a pull request a reply names, if it names one. */
export function pullRequestIn(text: string): string | undefined {
  return PULL_REQUEST.exec(text)?.[0];
}

/** The message that asks a task's lead to open a pull request for its branch. */
export function pullRequestMessage(branch: string, base: string | undefined): string {
  const into = base ? ` into ${base}` : '';
  return `[Review] The user approved this work. Push the branch ${branch} and open a pull request${into} with the tools you have, then report it with the office tool delivery_report (or reply with its address).`;
}

/**
 * Why accepting a task's copy did not finish: files the floor changed too that need a pick, or files another program
 * holds; undefined once it went through.
 */
export function acceptBlocked({ conflicts, locked, refused }: AcceptReport): CopyBlockedFailure | undefined {
  if (conflicts.length > 0) return new CopyBlockedFailure('conflicts', conflicts.length);
  if (locked.length > 0) return new CopyBlockedFailure('locked', locked.length);
  if (refused) return new CopyBlockedFailure('refused', refused.paths.length + refused.more);
  return undefined;
}
