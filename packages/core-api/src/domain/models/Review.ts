import type { CommandRefusal } from '@cubo/contract/kernel/CommandRefusal';
import type { FolderAccessQuestion } from '@cubo/contract/kernel/FolderAccess';
import type { DeliveryReport, TaskOutcome } from '@cubo/contract/kernel/Review';
import { Injectable } from '@nestjs/common';

import { CopyBlockedFailure } from './CopyBlockedFailure';
import type { TaskArtifacts } from './Files';
import type { Task } from './Task';
import type { AcceptReport, CopyConflict } from './TaskCopy';

export type { TaskOutcome } from '@cubo/contract/kernel/Review';

/** A check rule the office ran on the work: its command, whether it passed, and the end of what it printed. */
export type CheckRun = {
  readonly title: string;
  readonly command: string;
  readonly passed: boolean;
  readonly output: string;
  /** Why the office did not run it, when it refused. */
  readonly refused?: CommandRefusal;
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
  /** The work changed no file and no spec, so there is nothing to ship: the user reads it and closes it. */
  readonly answer?: true;
  /**
   * Files nobody committed in the task's worktree (at most {@link MAX_UNCOMMITTED_LISTED} named, `count` in all): a merge
   * takes commits only, so the work never ships on its own, and ships only once the user asks to commit them first.
   */
  readonly uncommitted?: { readonly paths: readonly string[]; readonly count: number };
  /** Merging the branch conflicted with the base (`into`) in `files`: it stays, to keep or to send back to resolve. */
  readonly mergeConflict?: { readonly into: string; readonly files: readonly string[] };
};

/**
 * A pull request the office follows: since when, its address once the lead named it, and what the lead last reported of
 * it.
 */
export type Following = {
  readonly since: string;
  readonly url?: string;
  readonly report?: DeliveryReport;
};
/** How many of the files nobody committed a packet names. */
export const MAX_UNCOMMITTED_LISTED = 20;
/** How much of a check's output a packet keeps: the end, where the failures are. */
export const MAX_CHECK_OUTPUT = 2000;
const PULL_REQUEST = /https?:\/\/[^\s<>()"'`]+?\/(?:pull|pulls|merge_requests|pull-requests)\/\d+/i;

/** What follows a task's turn: its outcome, review packet and pull request. */
@Injectable()
export class Review {
  /**
   * How a followed pull request ends, if it has: delivered once merged (its lead said so, or its branch reached the base)
   * and its next run is green or was never reported; dropped when its lead reported it closed.
   */
  followingOutcome(following: Following, branchMerged: boolean): TaskOutcome | undefined {
    const report = following.report;
    if (report?.state === 'closed') return 'dropped';
    const merged = branchMerged || report?.state === 'merged';
    const nextRun = report?.nextRun;
    return merged && (nextRun === undefined || nextRun === 'green') ? 'delivered' : undefined;
  }

  /**
   * Whether a packet finishes without the user: its task finishes on its own, it rests with nothing open (no question for
   * the user, no permission asked, no pull request followed) and the office ran at least one check and every one passed.
   * A floor with no checks yet always leaves the work for the user, and so does a worktree with files nobody committed.
   * One attempt of a race waits for the user to keep one.
   */
  finishesOnItsOwn(task: Task): boolean {
    const checks = task.review?.checks ?? [];
    return (
      task.finishOnItsOwn === true &&
      task.status === 'idle' &&
      checks.length > 0 &&
      checks.every((check) => check.passed) &&
      !task.review?.uncommitted &&
      (task.needsReply ?? []).length === 0 &&
      !task.pendingPermission &&
      !task.following &&
      !task.race
    );
  }

  /**
   * Whether a packet is an answer: the list of what its work changed was read (`changed`, undefined when it failed) and
   * is empty, its intended spec change has no deltas, and it is not one attempt of a race. An answer is closed, never
   * shipped: there is nothing to merge, accept or keep.
   */
  isAnswer(
    task: Pick<Task, 'race'>,
    changed: Pick<TaskArtifacts, 'files' | 'known'> | undefined,
    deltas: number,
  ): boolean {
    return (
      !task.race &&
      changed !== undefined &&
      changed.known !== false &&
      changed.files.length === 0 &&
      deltas === 0
    );
  }

  outputTail(output: string): string {
    const text = output.trim();
    return text.length > MAX_CHECK_OUTPUT ? `…${text.slice(-MAX_CHECK_OUTPUT)}` : text;
  }

  /** The files nobody committed, as a packet keeps them; undefined when there are none. */
  uncommittedOf(paths: readonly string[]): TaskReview['uncommitted'] {
    return paths.length > 0
      ? { paths: paths.slice(0, MAX_UNCOMMITTED_LISTED), count: paths.length }
      : undefined;
  }

  /** Whether two notes of the files nobody committed list the same files. */
  sameUncommitted(listed: TaskReview['uncommitted'], now: TaskReview['uncommitted']): boolean {
    return listed?.count === now?.count && listed?.paths.join('\0') === now?.paths.join('\0');
  }

  /** The message of the commit the office makes of a task's uncommitted work, once the user asked for it. */
  commitMessage(title: string): string {
    return `Uncommitted work from ${title}`;
  }

  /** The address of a pull request a reply names, if it names one. */
  pullRequestIn(text: string): string | undefined {
    return PULL_REQUEST.exec(text)?.[0];
  }

  /** The message that asks a task's lead to open a pull request for its branch. */
  pullRequestMessage(branch: string, base: string | undefined): string {
    const into = base ? ` into ${base}` : '';
    return `[Review] The user approved this work. Push the branch ${branch} and open a pull request${into} with the tools you have, then report it with the office tool delivery_report (or reply with its address).`;
  }

  /**
   * Why accepting a task's copy did not finish: files the floor changed too that need a pick, or files another program
   * holds; undefined once it went through.
   */
  acceptBlocked({ conflicts, locked, refused }: AcceptReport): CopyBlockedFailure | undefined {
    if (conflicts.length > 0) return new CopyBlockedFailure('conflicts', conflicts.length);
    if (locked.length > 0) return new CopyBlockedFailure('locked', locked.length);
    if (refused) return new CopyBlockedFailure('refused', refused.paths.length + refused.more);
    return undefined;
  }
}
