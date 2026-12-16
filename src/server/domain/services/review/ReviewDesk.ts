import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { ConflictPick, DeliveryReport, ShipWay } from '#shared/kernel/Review';

import type { Floor } from '../../models/floor/Floor';
import { lastReply } from '../../models/oracle/TurnReading';
import { playbookUnderWay } from '../../models/playbook/Playbook';
import type { Rule, RulePlace } from '../../models/rule/Rule';
import { InvalidTaskTransitionFailure } from '../../models/task/failures/InvalidTaskTransitionFailure';
import { NoBranchFailure } from '../../models/task/failures/NoBranchFailure';
import { TaskNotFoundFailure } from '../../models/task/failures/TaskNotFoundFailure';
import {
  acceptBlocked,
  type CheckRun,
  finishesOnItsOwn,
  followingOutcome,
  outputTail,
  pullRequestIn,
  pullRequestMessage,
  type TaskOutcome,
  type TaskReview,
} from '../../models/task/Review';
import { isOpen, isSubTask, ownFolder, type Task } from '../../models/task/Task';
import type { CopyBlockedFailure } from '../../models/workspace/CopyBlockedFailure';
import type { TaskCopy } from '../../models/workspace/TaskCopy';
import type { WorkspaceFailure } from '../../models/workspace/WorkspaceFailure';
import type { Branches } from '../../ports/Branches';
import type { CheckCommands } from '../../ports/CheckCommands';
import type { Repository } from '../../ports/Repository';
import type { Clock } from '../../ports/System';
import type { TaskCopies } from '../../ports/TaskCopies';
import type { TaskJournal } from '../tasks/TaskJournal';
import type { MessageFailure, TasksService } from '../tasks/TasksService';

/** How often the office looks at the pull requests it follows. */
export const FOLLOW_CHECK_MS = 5 * 60 * 1000;

/** How long a check rule may run before it counts as failed. */
export const CHECK_TIMEOUT_MS = 10 * 60 * 1000;

type ReviewFailure = MessageFailure | WorkspaceFailure | CopyBlockedFailure;

type CheckSource = { forPlace(place: RulePlace): readonly Pick<Rule, 'kind' | 'title' | 'text'>[] };

type InReview = Task & { readonly review: TaskReview };

/**
 * The review desk: a task whose turn ends with the work done becomes a packet, with the checks the office ran on it. The
 * user ships it (merged, through a pull request, or accepted: a task's copy then goes back to the floor), keeps it as a
 * branch, or drops it. Pull requests are followed until their branch reaches the base, those the lead opened on its own too.
 */
export class ReviewDesk {
  constructor(
    private readonly journal: TaskJournal,
    private readonly rules: CheckSource,
    private readonly checks: CheckCommands,
    private readonly floors: Repository<Floor>,
    private readonly branches: Branches,
    private readonly tasks: Pick<TasksService, 'send' | 'close'>,
    private readonly clock: Clock,
    private readonly copies: Pick<TaskCopies, 'accept'>,
  ) {}

  /**
   * A turn ended. A reply that names a pull request starts following it; otherwise a task of the user's own, idle with
   * nobody working for it, becomes a packet once the office ran its check rules. A task that moved on meanwhile is left, and
   * so is one whose playbook still moves the work on.
   */
  async turnEnded(ended: Task): Promise<void> {
    const task = this.journal.get(ended.id);
    if (task?.status !== 'idle' || isSubTask(task) || task.repeat || playbookUnderWay(task)) return;
    if (this.withColleagues(task.id)) return;
    const [entries] = await this.journal.transcript(task.id);
    const summary = lastReply(entries ?? []);
    const url = task.worktree ? pullRequestIn(summary) : undefined;
    if (url) {
      this.journal.save({ ...task, following: { since: task.following?.since ?? this.clock.now(), url } });
      return;
    }
    if (task.following) return;
    const checks = await this.runChecks(task);
    const current = this.journal.get(task.id)!;
    if (current.turns !== task.turns || current.status !== 'idle') return;
    this.journal.save({ ...current, review: { since: this.clock.now(), summary, checks } });
  }

  /**
   * Once the turn's reply was read, a packet whose task finishes on its own is shipped as the user would: merged into the
   * base when it has a branch, accepted otherwise (its copy going back to the floor). A task that moved on meanwhile is
   * left, and so is one whose merge fails or whose copy has files to pick: it stays a packet for the user.
   */
  async finishOnItsOwn(ended: Task): Promise<void> {
    const task = this.journal.get(ended.id);
    if (task?.turns !== ended.turns || !finishesOnItsOwn(task)) return;
    await this.ship(task.id, task.worktree ? 'merge' : 'accept');
  }

  /**
   * Ships a packet: merges its branch into the base, asks its lead for a pull request, or accepts it. Accepting a task's
   * copy writes its changes to the floor first, with the user's picks for files the floor changed too; while a file still
   * conflicts or is locked, the packet stays and lists them.
   */
  async ship(
    taskId: string,
    way: ShipWay,
    picks?: Readonly<Record<string, ConflictPick>>,
  ): Promise<Result<void, ReviewFailure>> {
    const [task, failure] = this.inReview(taskId, 'ship');
    if (failure) return Fail(failure);
    if (way === 'accept') {
      const [, copyFailure] = task.copy ? await this.acceptCopy(task, task.copy, picks ?? {}) : [];
      return copyFailure ? Fail(copyFailure) : this.end(task, 'delivered');
    }
    const worktree = task.worktree;
    if (!worktree) return Fail(new InvalidTaskTransitionFailure(taskId, task.status, way));
    const [floor, floorFailure] = await this.floors.get(task.floorId);
    if (floorFailure) return Fail(floorFailure);
    const base = floor?.git?.baseBranch;
    if (way === 'pullRequest') {
      this.journal.save({ ...task, following: { since: this.clock.now() } });
      return this.tasks.send(taskId, pullRequestMessage(worktree.branch, base));
    }
    const [, mergeFailure] = await this.branches.merge(worktree.repository, worktree.branch, base);
    if (mergeFailure) return Fail(mergeFailure);
    return this.end(task, 'delivered');
  }

  /** Ends a packet's task without shipping it: its branch stays for later. */
  async keep(taskId: string): Promise<Result<void, ReviewFailure>> {
    const [task, failure] = this.inReview(taskId, 'keep');
    if (failure) return Fail(failure);
    return this.end(task, 'kept');
  }

  /** Ends a packet's task and lets its work go: its branch is deleted once the worktree is gone. */
  async drop(taskId: string): Promise<Result<void, ReviewFailure>> {
    const [task, failure] = this.inReview(taskId, 'drop');
    if (failure) return Fail(failure);
    const [, closeFailure] = await this.end(task, 'dropped');
    if (closeFailure) return Fail(closeFailure);
    // A worktree with changes nobody committed stays, and so does its branch: git refuses to delete it.
    if (task.worktree) await this.branches.remove(task.worktree.repository, task.worktree.branch);
    return Ok(undefined);
  }

  /**
   * Keeps one attempt of a race: the others end dropped, their branches deleted once their worktrees are gone, and the one
   * kept stays a packet to ship.
   */
  async keepAttempt(taskId: string): Promise<Result<void, ReviewFailure>> {
    const [task, failure] = this.inReview(taskId, 'keep the attempt');
    if (failure) return Fail(failure);
    const race = task.race;
    if (!race) return Fail(new InvalidTaskTransitionFailure(taskId, task.status, 'keep the attempt'));
    const others = this.journal
      .all()
      .filter((other) => other.race?.id === race.id && other.id !== taskId && !other.outcome);
    for (const other of others) {
      if (isOpen(other)) {
        const [, closeFailure] = await this.tasks.close(other.id);
        if (closeFailure) return Fail(closeFailure);
      }
      this.journal.save({ ...this.journal.get(other.id)!, outcome: 'dropped' });
      if (other.worktree) await this.branches.remove(other.worktree.repository, other.worktree.branch);
    }
    return Ok(undefined);
  }

  /**
   * The lead reports its pull request: the office follows it from now on, and settles it at once when the report says
   * how it ended.
   */
  async report(
    taskId: string,
    report: Omit<DeliveryReport, 'reportedAt'> & { readonly url?: string },
  ): Promise<Result<TaskOutcome | undefined, TaskNotFoundFailure | NoBranchFailure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    if (!task.worktree) return Fail(new NoBranchFailure(taskId));
    const { url, ...state } = report;
    const now = this.clock.now();
    const address = url ?? task.following?.url;
    const followed: Task = {
      ...task,
      following: {
        since: task.following?.since ?? now,
        ...(address ? { url: address } : {}),
        report: { ...state, reportedAt: now },
      },
    };
    this.journal.save(followed);
    return Ok(await this.settle(followed, false));
  }

  /**
   * Looks at every pull request followed: one merged whose next run is green (or was never reported) is delivered, one
   * reported closed is dropped, and either way its task closes.
   */
  async follow(): Promise<void> {
    const followed = this.journal.all().filter((task) => task.following && !task.outcome && task.worktree);
    for (const task of followed) {
      const [floor] = await this.floors.get(task.floorId);
      const { repository, branch } = task.worktree!;
      await this.settle(task, await this.branches.merged(repository, branch, floor?.git?.baseBranch));
    }
  }

  private async settle(task: Task, branchMerged: boolean): Promise<TaskOutcome | undefined> {
    const outcome = followingOutcome(task.following!, branchMerged);
    if (!outcome) return undefined;
    if (isOpen(task)) await this.tasks.close(task.id);
    const { following: _following, ...rest } = this.journal.get(task.id)!;
    this.journal.save({ ...rest, outcome });
    return outcome;
  }

  private inReview(
    taskId: string,
    action: string,
  ): Result<InReview, TaskNotFoundFailure | InvalidTaskTransitionFailure> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const review = task.review;
    return review ? Ok({ ...task, review }) : Fail(new InvalidTaskTransitionFailure(taskId, task.status, action));
  }

  /** Writes a task's copy back to the floor; files to pick or locked ones stay on the packet for the user. */
  private async acceptCopy(
    task: InReview,
    copy: TaskCopy,
    picks: Readonly<Record<string, ConflictPick>>,
  ): Promise<Result<void, WorkspaceFailure | CopyBlockedFailure>> {
    const [report, failure] = await this.copies.accept(copy, picks);
    if (failure) return Fail(failure);
    const blocked = acceptBlocked(report);
    if (!blocked) return Ok(undefined);
    const { conflicts, locked, refused } = report;
    const { refused: _earlier, ...review } = task.review;
    this.journal.save({ ...task, review: { ...review, conflicts, locked, ...(refused ? { refused } : {}) } });
    return Fail(blocked);
  }

  private async end(task: Task, outcome: TaskOutcome): Promise<Result<void, ReviewFailure>> {
    const [, failure] = await this.tasks.close(task.id);
    if (failure) return Fail(failure);
    this.journal.save({ ...this.journal.get(task.id)!, outcome });
    return Ok(undefined);
  }

  /** The floor's check rules that reach the task, each run in the task's folder. */
  private async runChecks(task: Task): Promise<readonly CheckRun[]> {
    const rules = this.rules.forPlace(task).filter((rule) => rule.kind === 'check');
    const [floor] = await this.floors.get(task.floorId);
    const cwd = ownFolder(task) ?? floor?.path;
    const runs: CheckRun[] = [];
    if (!cwd) return runs;
    for (const rule of rules) {
      const [output, failure] = await this.checks.run(rule.text, cwd, CHECK_TIMEOUT_MS);
      runs.push({
        title: rule.title,
        command: rule.text,
        passed: !failure,
        output: outputTail(failure ? failure.message : output),
      });
    }
    return runs;
  }

  private withColleagues(taskId: string): boolean {
    return this.journal.all().some((task) => task.parentTaskId === taskId && isOpen(task));
  }
}
