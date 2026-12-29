import type { ConflictPick, DeliveryReport, ShipWay } from '@cubo/contract/kernel/Review';
import type { DeltaPick } from '@cubo/contract/kernel/Spec';
import { Fail, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
import { CommitFailure } from '../../models/CommitFailure';
import type { CopyBlockedFailure } from '../../models/CopyBlockedFailure';
import { DeskTaskFailure } from '../../models/DeskTaskFailure';
import type { TaskArtifacts } from '../../models/Files';
import { InvalidTaskTransitionFailure } from '../../models/InvalidTaskTransitionFailure';
import { MergeConflictFailure } from '../../models/MergeConflictFailure';
import { NoBranchFailure } from '../../models/NoBranchFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaybookRules } from '../../models/PlaybookRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type CheckRun, Review, type TaskOutcome, type TaskReview } from '../../models/Review';
import type { SpecPicksNeededFailure } from '../../models/SpecPicksNeededFailure';
import type { Task } from '../../models/Task';
import type { TaskCopy } from '../../models/TaskCopy';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TurnReading } from '../../models/TurnReading';
import { UncommittedWorkFailure } from '../../models/UncommittedWorkFailure';
import type { WorkspaceFailure } from '../../models/WorkspaceFailure';
import type { Worktree } from '../../models/Worktree';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Branches, type MergeFailure } from '../../ports/Branches';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { CheckCommands } from '../../ports/CheckCommands';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskCopies } from '../../ports/TaskCopies';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type FilesFailure, FilesService } from '../files-service/FilesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { RulesService } from '../rules-service/RulesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../spec-change-service/SpecChangeService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
import { type MessageFailure, TasksService } from '../tasks-service/TasksService';

/** How often the office looks at the pull requests it follows. */
export const FOLLOW_CHECK_MS = 5 * 60 * 1000;

/** How long a check rule may run before it counts as failed. */
export const CHECK_TIMEOUT_MS = 10 * 60 * 1000;

type ReviewFailure =
  | MessageFailure
  | WorkspaceFailure
  | CopyBlockedFailure
  | DeskTaskFailure
  | SpecPicksNeededFailure
  | UncommittedWorkFailure
  | CommitFailure
  | MergeFailure;

type InReview = Task & { readonly review: TaskReview };

/**
 * The review desk: a task whose turn ends with the work done becomes a packet, with the checks the office ran on it. The
 * user ships it (merged, through a pull request, or accepted: a task's copy then goes back to the floor), keeps it as a
 * branch, or drops it. Pull requests are followed until their branch reaches the base, those the lead opened on its own too.
 */
@Injectable()
export class ReviewDesk {
  constructor(
    private readonly journal: TaskJournal,
    private readonly rules: RulesService,
    private readonly checks: CheckCommands,
    private readonly floors: FloorsRepository,
    private readonly branches: Branches,
    @Inject(forwardRef(() => TasksService)) private readonly tasks: TasksService,
    private readonly clock: Clock,
    private readonly copies: TaskCopies,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly playbookRules: PlaybookRules,
    private readonly turnReading: TurnReading,
    private readonly review: Review,
    private readonly specChanges: SpecChangeService,
    /** Reads what the work changed, so a packet that changed nothing is an answer. */
    private readonly files: FilesService,
    private readonly events: OfficeEvents,
  ) {}

  /**
   * A turn ended. A reply that names a pull request starts following it; otherwise a task of the user's own, idle with
   * nobody working for it, becomes a packet once the office ran its check rules. A task that moved on meanwhile is left, and
   * so is one whose playbook still moves the work on.
   */
  async turnEnded(ended: Task): Promise<void> {
    const task = this.journal.get(ended.id);
    // The floor director's desk is never a packet: the director routes the work, and never builds it.
    if (
      task?.status !== 'idle' ||
      task.desk ||
      this.taskLifecycle.isSubTask(task) ||
      task.repeat ||
      this.playbookRules.playbookUnderWay(task)
    )
      return;
    if (this.withColleagues(task.id)) return;
    const [entries] = await this.journal.transcript(task.id);
    const summary = this.turnReading.lastReply(entries ?? []);
    const url = task.worktree ? this.review.pullRequestIn(summary) : undefined;
    if (url) {
      this.journal.save({
        ...task,
        following: { since: task.following?.since ?? this.clock.now(), url },
      });
      return;
    }
    if (task.following) return;
    const checks = await this.runChecks(task);
    const [changed] = await this.files.taskFiles(task.id);
    const [dirty] = task.worktree ? await this.branches.uncommitted(task.worktree.path) : [];
    const uncommitted = this.review.uncommittedOf(dirty ?? []);
    const answer = this.review.isAnswer(
      task,
      changed,
      this.specChanges.of(task.id)?.deltas.length ?? 0,
    );
    const current = this.journal.get(task.id)!;
    // A task rewound while its checks ran waits for the user's message, not for a packet.
    if (current.turns !== task.turns || current.status !== 'idle' || current.recap !== undefined)
      return;
    this.journal.save({
      ...current,
      review: {
        since: this.clock.now(),
        summary,
        checks,
        ...(answer ? { answer: true } : {}),
        ...(uncommitted ? { uncommitted } : {}),
      },
    });
  }

  /**
   * Once the turn's reply was read, a packet whose task finishes on its own is shipped as the user would: merged into the
   * base when it has a branch, accepted otherwise (its copy going back to the floor). A task that moved on meanwhile is
   * left, and so is one whose merge fails, whose copy has files to pick or whose intended change has deltas the floor's
   * spec moved past: it stays a packet for the user. The user is told what its change wrote into the floor's spec. An
   * answer (nothing changed) is closed instead, as the user would after reading it, and never counts as delivered.
   */
  async finishOnItsOwn(ended: Task): Promise<void> {
    const task = this.journal.get(ended.id);
    if (task?.turns !== ended.turns || task.desk || !this.review.finishesOnItsOwn(task)) return;
    if (task.review?.answer) {
      await this.tasks.close(task.id);
      return;
    }
    await this.shipNow(task.id, task.worktree ? 'merge' : 'accept', {}, {}, true);
  }

  /**
   * Ships a packet: merges its branch into the base, asks its lead for a pull request, or accepts it. Accepting a task's
   * copy writes its changes to the floor first, with the user's picks for files the floor changed too; while a file still
   * conflicts or is locked, the packet stays and lists them. Any way, each delta of the task's intended change that the
   * floor's spec moved past needs the user's pick first (`specPicks`); a delivered packet writes the change into the spec.
   * A branch whose worktree has files nobody committed ships only when the user asks to `commit` them first. A branch the
   * user already merged by hand is delivered as it is, and the user told it is already in the base.
   */
  ship(
    taskId: string,
    way: ShipWay,
    picks: Readonly<Record<string, ConflictPick>> = {},
    specPicks: Readonly<Record<string, DeltaPick>> = {},
    commit = false,
  ): Promise<Result<void, ReviewFailure>> {
    return this.shipNow(taskId, way, picks, specPicks, false, commit);
  }

  private async shipNow(
    taskId: string,
    way: ShipWay,
    picks: Readonly<Record<string, ConflictPick>>,
    specPicks: Readonly<Record<string, DeltaPick>>,
    notify: boolean,
    commit = false,
  ): Promise<Result<void, ReviewFailure>> {
    const [task, failure] = this.inReview(taskId, 'ship');
    if (failure) return Fail(failure);
    const [, picksNeeded] = await this.specChanges.pick(taskId, specPicks);
    if (picksNeeded) return Fail(picksNeeded);
    if (way === 'accept') {
      const [, copyFailure] = task.copy ? await this.acceptCopy(task, task.copy, picks) : [];
      return copyFailure ? Fail(copyFailure) : this.end(task, 'delivered', notify);
    }
    const worktree = task.worktree;
    if (!worktree) return Fail(new InvalidTaskTransitionFailure(taskId, task.status, way));
    const [, commitFailure] = await this.commitFirst(task, commit);
    if (commitFailure) return Fail(commitFailure);
    const [floor, floorFailure] = await this.floors.get(task.floorId);
    if (floorFailure) return Fail(floorFailure);
    const base = floor?.git?.baseBranch;
    if (way === 'pullRequest') {
      this.journal.save({ ...task, following: { since: this.clock.now() } });
      return this.tasks.send(taskId, this.review.pullRequestMessage(worktree.branch, base));
    }
    const [merged, mergeFailure] = await this.branches.merge(
      worktree.repository,
      worktree.branch,
      base,
    );
    // Every merge replaces what the last one noted: a conflict keeps the packet with the files that conflict, so the user
    // can keep it or send it back to resolve; any other outcome clears the note.
    const { mergeConflict: _last, ...review } = this.journal.get(taskId)!.review!;
    const conflict = isFailure(MergeConflictFailure)(mergeFailure)
      ? { mergeConflict: { into: mergeFailure.into, files: mergeFailure.files } }
      : {};
    this.journal.save({ ...this.journal.get(taskId)!, review: { ...review, ...conflict } });
    if (mergeFailure) return Fail(mergeFailure);
    return this.end(task, 'delivered', notify, merged.already ? merged.into : undefined);
  }

  /** The user merged the branch by hand before: it was delivered as it was, and the user is told it is already in. */
  private tellAlreadyIn(task: Task, into: string): void {
    this.events.publish({
      type: 'notice',
      notice: {
        kind: 'alreadyMerged',
        taskId: task.id,
        title: task.title,
        ...(task.staffId ? { staffId: task.staffId } : {}),
        into,
      },
    });
  }

  /**
   * Ends a packet's task without shipping it: its branch stays for later, and its intended change is let go. Files nobody
   * committed in its worktree would go with the worktree, so it is kept only when the user asks to `commit` them first.
   */
  async keep(taskId: string, commit = false): Promise<Result<void, ReviewFailure>> {
    const [task, failure] = this.inReview(taskId, 'keep');
    if (failure) return Fail(failure);
    const [, commitFailure] = await this.commitFirst(task, commit);
    if (commitFailure) return Fail(commitFailure);
    return this.end(task, 'kept');
  }

  /**
   * Commits the files nobody committed in a task's worktree, only when the user asked to (`commit`): without it, such
   * files stop the work, since a merge, a pull request or a kept branch would leave them behind.
   */
  private async commitFirst(
    task: InReview,
    commit: boolean,
  ): Promise<Result<void, WorkspaceFailure | UncommittedWorkFailure | CommitFailure>> {
    if (!task.worktree) return Ok(undefined);
    const [dirty, failure] = await this.branches.uncommitted(task.worktree.path);
    if (failure) return Fail(failure);
    if (dirty.length === 0) return Ok(undefined);
    if (!commit) {
      // The packet may have been built clean (or before git could be read): it lists the files now, so the user sees
      // the buttons that commit them first.
      this.listUncommittedNow(task.id, dirty);
      return Fail(new UncommittedWorkFailure(dirty.length));
    }
    const [, commitFailure] = await this.branches.commitAll(
      task.worktree.path,
      this.review.commitMessage(task.title),
    );
    if (commitFailure) return Fail(new CommitFailure(commitFailure.message));
    // Every file is committed now, whatever the merge after does: the packet shows the plain ways to ship again.
    this.listUncommittedNow(task.id, []);
    return Ok(undefined);
  }

  /**
   * What a task's work changed, read each time Review opens. An open packet's note of files nobody committed is read
   * again with it: a worktree that could not be read when the packet was built shows its "Commit and …" buttons once it
   * can. While the worktree still cannot be read, the note stays as it was. A ship that wrote the packet or ended the
   * task while git was read found out later than this read did: what it wrote stays.
   */
  async taskFiles(
    taskId: string,
  ): Promise<Result<TaskArtifacts, FilesFailure | TaskNotFoundFailure>> {
    const files = await this.files.taskFiles(taskId);
    const [task] = this.inReview(taskId, 'read');
    if (task?.worktree && !task.outcome) {
      const [dirty] = await this.branches.uncommitted(task.worktree.path);
      const [now] = this.inReview(taskId, 'read');
      if (dirty && now && !now.outcome && now.review === task.review)
        this.listUncommitted(now, dirty);
    }
    return files;
  }

  /** Lists the files nobody committed over the packet as it is now; a packet ended meanwhile is left as it is. */
  private listUncommittedNow(taskId: string, paths: readonly string[]): void {
    const [current] = this.inReview(taskId, 'read');
    if (current) this.listUncommitted(current, paths);
  }

  /**
   * Lists on the packet the files nobody committed in the task's worktree, or none, over the packet as it is now
   * (`current`, read after any wait): what a ship noted meanwhile stays. A list that did not change is not saved again.
   */
  private listUncommitted(current: InReview, paths: readonly string[]): void {
    const { uncommitted: listed, ...review } = current.review;
    const uncommitted = this.review.uncommittedOf(paths);
    if (this.review.sameUncommitted(listed, uncommitted)) return;
    this.journal.save({
      ...current,
      review: { ...review, ...(uncommitted ? { uncommitted } : {}) },
    });
  }

  /**
   * Ends a packet's task and lets its work go: its branch is deleted once the worktree is gone. Work whose changes could
   * not be read is kept rather than thrown away unseen, and the user is told so; a clean worktree goes all the same.
   */
  async drop(taskId: string): Promise<Result<void, ReviewFailure>> {
    const [task, failure] = this.inReview(taskId, 'drop');
    if (failure) return Fail(failure);
    const [listed] = task.worktree ? await this.files.taskFiles(taskId) : [];
    const [, closeFailure] = await this.end(task, 'dropped');
    if (closeFailure) return Fail(closeFailure);
    // A worktree with changes nobody committed stays, and so does its branch: git refuses to delete it. Git refuses to
    // remove a worktree it cannot read too. Only a branch that stayed means the work is still there.
    if (!task.worktree) return Ok(undefined);
    const [, kept] = await this.branches.remove(task.worktree.repository, task.worktree.branch);
    if (kept && listed?.known === false) this.tellWorkKept(task, task.worktree);
    return Ok(undefined);
  }

  /** The user dropped work whose changes could not be read: it was kept, on its branch in its worktree, for them. */
  private tellWorkKept(task: Task, worktree: Worktree): void {
    this.events.publish({
      type: 'notice',
      notice: {
        kind: 'workKept',
        taskId: task.id,
        title: task.title,
        ...(task.staffId ? { staffId: task.staffId } : {}),
        branch: worktree.branch,
        folder: worktree.path,
      },
    });
  }

  /**
   * Keeps one attempt of a race: the others end dropped, their intended changes let go and their branches deleted once
   * their worktrees are gone, and the one kept stays a packet to ship.
   */
  async keepAttempt(taskId: string): Promise<Result<void, ReviewFailure>> {
    const [task, failure] = this.inReview(taskId, 'keep the attempt');
    if (failure) return Fail(failure);
    const race = task.race;
    if (!race)
      return Fail(new InvalidTaskTransitionFailure(taskId, task.status, 'keep the attempt'));
    const others = this.journal
      .all()
      .filter((other) => other.race?.id === race.id && other.id !== taskId && !other.outcome);
    for (const other of others) {
      await this.specChanges.discard(other.id);
      if (this.taskLifecycle.isOpen(other)) {
        const [, closeFailure] = await this.tasks.close(other.id);
        if (closeFailure) return Fail(closeFailure);
      }
      this.journal.save({ ...this.journal.get(other.id)!, outcome: 'dropped' });
      if (other.worktree)
        await this.branches.remove(other.worktree.repository, other.worktree.branch);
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
  ): Promise<
    Result<TaskOutcome | undefined, TaskNotFoundFailure | NoBranchFailure | DeskTaskFailure>
  > {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    if (task.desk) return Fail(new DeskTaskFailure(taskId));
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
   * Looks at every pull request followed: one merged whose next run is green (or was never reported) is delivered, its
   * intended change written into the floor's spec and the user told; one reported closed is dropped, its change let go.
   * Either way its task closes. A pull request settled twice (its report and a look both see it end) writes its change once.
   */
  async follow(): Promise<void> {
    const followed = this.journal
      .all()
      .filter((task) => task.following && !task.outcome && task.worktree);
    for (const task of followed) {
      const [floor] = await this.floors.get(task.floorId);
      const { repository, branch } = task.worktree!;
      await this.settle(
        task,
        await this.branches.merged(repository, branch, floor?.git?.baseBranch),
      );
    }
  }

  private async settle(task: Task, branchMerged: boolean): Promise<TaskOutcome | undefined> {
    const outcome = this.review.followingOutcome(task.following!, branchMerged);
    if (!outcome) return undefined;
    if (outcome === 'delivered') await this.specChanges.apply(task, true);
    else await this.specChanges.discard(task.id);
    if (this.taskLifecycle.isOpen(task)) await this.tasks.close(task.id);
    const { following: _following, ...rest } = this.journal.get(task.id)!;
    this.journal.save({ ...rest, outcome });
    return outcome;
  }

  private inReview(
    taskId: string,
    action: string,
  ): Result<InReview, TaskNotFoundFailure | InvalidTaskTransitionFailure | DeskTaskFailure> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    // The floor director's desk is shipped, kept or dropped by nobody: it stays open while they are hired.
    if (task.desk) return Fail(new DeskTaskFailure(taskId));
    const review = task.review;
    return review
      ? Ok({ ...task, review })
      : Fail(new InvalidTaskTransitionFailure(taskId, task.status, action));
  }

  /** Writes a task's copy back to the floor; files to pick or locked ones stay on the packet for the user. */
  private async acceptCopy(
    task: InReview,
    copy: TaskCopy,
    picks: Readonly<Record<string, ConflictPick>>,
  ): Promise<Result<void, WorkspaceFailure | CopyBlockedFailure>> {
    const [report, failure] = await this.copies.accept(copy, picks);
    if (failure) return Fail(failure);
    const blocked = this.review.acceptBlocked(report);
    if (!blocked) return Ok(undefined);
    const { conflicts, locked, refused } = report;
    const { refused: _earlier, ...review } = task.review;
    this.journal.save({
      ...task,
      review: { ...review, conflicts, locked, ...(refused ? { refused } : {}) },
    });
    return Fail(blocked);
  }

  /**
   * Ends a packet's task: delivered work writes its intended change into the floor's spec, any other lets it go. A branch
   * found `alreadyIn` a base (merged by hand) tells the user so once the task ended.
   */
  private async end(
    task: Task,
    outcome: TaskOutcome,
    notify = false,
    alreadyIn?: string,
  ): Promise<Result<void, ReviewFailure>> {
    if (outcome === 'delivered') await this.specChanges.apply(task, notify);
    else await this.specChanges.discard(task.id);
    const [, failure] = await this.tasks.close(task.id);
    if (failure) return Fail(failure);
    this.journal.save({ ...this.journal.get(task.id)!, outcome });
    if (alreadyIn) this.tellAlreadyIn(task, alreadyIn);
    return Ok(undefined);
  }

  /**
   * The floor's check rules that reach the task, each run in the task's folder. One the office refuses, by a limit or for
   * naming its own address, does not start and has not passed.
   */
  private async runChecks(task: Task): Promise<readonly CheckRun[]> {
    const rules = this.rules.forPlace(task).filter((rule) => rule.kind === 'check');
    const [floor] = await this.floors.get(task.floorId);
    const cwd = this.taskLifecycle.ownFolder(task) ?? floor?.path;
    const runs: CheckRun[] = [];
    if (!cwd) return runs;
    for (const rule of rules) {
      const refused = this.rules.lineRefusal(task, rule.text);
      if (refused) {
        runs.push({
          title: rule.title,
          command: rule.text,
          passed: false,
          output: refused.explanation,
          refused: refused.refusal,
        });
        continue;
      }
      const [output, failure] = await this.checks.run(rule.text, cwd, CHECK_TIMEOUT_MS);
      runs.push({
        title: rule.title,
        command: rule.text,
        passed: !failure,
        output: this.review.outputTail(failure ? failure.message : output),
      });
    }
    return runs;
  }

  private withColleagues(taskId: string): boolean {
    return this.journal
      .all()
      .some((task) => task.parentTaskId === taskId && this.taskLifecycle.isOpen(task));
  }
}
