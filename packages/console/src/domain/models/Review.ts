import type { OfficeSnapshot, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { TASK_OUTCOMES, type TaskOutcome } from '@cubo/contract/kernel/Review';
import type { DeltaPick, ScenarioMark, SpecChangeView } from '@cubo/contract/kernel/Spec';
import type { TaskState, TaskStates } from '@cubo/contract/kernel/TaskStates';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export type WeekOutcomes = Readonly<Record<TaskOutcome, number>>;

export const OUTCOMES = TASK_OUTCOMES;

/** A comment on a line of the changes, for the lead. */
export type LineComment = { readonly path: string; readonly line: number; readonly text: string };

/** Where a race's attempt stands, as every view names it: its state, or closed work's ending, else closed. */
export type AttemptState = TaskState | TaskOutcome | 'closed';

/** The states of an attempt still in the race: a failed or stopped one is out of it until restarted. */
const IN_THE_RACE: ReadonlySet<AttemptState> = new Set([
  'needsYou',
  'readyForReview',
  'working',
  'queued',
]);

/** How many of an intended change's scenarios checks verified, of all it has. */
export type ScenarioTally = { readonly verified: number; readonly total: number };

/** The work waiting for the user's review, and what the review sends back. */
export class Review {
  constructor(private readonly taskStates: TaskStates) {}

  /** Packets waiting for the user: idle tasks of their own whose work is done, nothing asked, the oldest first. */
  waitingPackets(snapshot: Pick<OfficeSnapshot, 'tasks'>): readonly TaskView[] {
    return snapshot.tasks
      .filter(
        (task) =>
          task.review &&
          task.status === 'idle' &&
          !task.parentTaskId &&
          !task.following &&
          !task.needsReply?.length,
      )
      .sort((a, b) => a.review!.since.localeCompare(b.review!.since));
  }

  /**
   * Whether a packet merges in one click, with nothing to read or pick first: it has checks and every one passed, its
   * branch has no conflict, no locked or uncommitted file and no files the person may not write, it changed something, and
   * its intended spec change (`change`, when it has one) has no delta out of date, which Review asks you to pick for.
   */
  mergesInOneClick(task: TaskView, change?: SpecChangeView): boolean {
    const review = task.review;
    if (!review || !task.worktree || review.answer || review.uncommitted || review.refused)
      return false;
    if (change && change.outdated.length > 0) return false;
    if (review.mergeConflict || review.conflicts?.length || review.locked?.length) return false;
    return review.checks.length > 0 && review.checks.every((check) => check.passed);
  }

  /** Pull requests the office follows until their branch reaches the base, the newest first. */
  followedPullRequests(snapshot: Pick<OfficeSnapshot, 'tasks'>): readonly TaskView[] {
    return snapshot.tasks
      .filter((task) => task.following && !task.outcome)
      .sort((a, b) => b.following!.since.localeCompare(a.following!.since));
  }

  /** How the week's work ended: delivered, kept and dropped in the last seven days. */
  thisWeek(snapshot: Pick<OfficeSnapshot, 'tasks'>, now: number): WeekOutcomes {
    const counts = { delivered: 0, kept: 0, dropped: 0 };
    for (const task of snapshot.tasks) {
      if (task.outcome && task.closedAt && now - Date.parse(task.closedAt) <= WEEK_MS)
        counts[task.outcome] += 1;
    }
    return counts;
  }

  /** The comments as one message for the lead, file by file in line order, with what the user added. */
  commentsMessage(comments: readonly LineComment[], note: string): string {
    const sorted = [...comments].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
    const lines = sorted.map(
      (comment) => `- ${comment.path}, line ${comment.line}: ${comment.text.trim()}`,
    );
    const words = note.trim();
    return ['[Review] Changes requested.', ...(words ? [words] : []), ...lines].join('\n');
  }

  /** The message that sends a branch whose merge conflicted back to its person, to merge the base in and resolve it. */
  resolveConflictMessage(branch: string, into: string, files: readonly string[]): string {
    return [
      `[Review] Merging ${branch} into ${into} conflicts in:`,
      ...files.map((file) => `- ${file}`),
      `Merge ${into} into your branch, resolve the conflicts, commit the result, and tell me when it is done.`,
    ].join('\n');
  }

  /** A race's attempts in order, each with where it stands as every view names it, or how it ended. */
  raceAttempts(
    snapshot: Pick<OfficeSnapshot, 'tasks'>,
    raceId: string,
  ): readonly { readonly task: TaskView; readonly state: AttemptState }[] {
    return snapshot.tasks
      .filter((task) => task.race?.id === raceId)
      .sort((a, b) => a.race!.attempt - b.race!.attempt)
      .map((task) => ({
        task,
        state: this.taskStates.labelOf(this.taskStates.displayStateOf(task, snapshot)),
      }));
  }

  /** Whether a race is still to be decided: more than one of its attempts is still in it (not failed, stopped or ended). */
  undecided(attempts: readonly { readonly state: AttemptState }[]): boolean {
    return attempts.filter(({ state }) => IN_THE_RACE.has(state)).length > 1;
  }

  /** The key of a comment on a line of the changes. */
  commentKey(path: string, line: number): string {
    return `${path}:${line}`;
  }

  /** What the latest check found of a scenario of an intended change; none before any check. */
  scenarioMark(change: SpecChangeView, scenarioId: string): ScenarioMark | undefined {
    return change.marks
      .filter((mark) => mark.scenarioId === scenarioId)
      .reduce<ScenarioMark | undefined>(
        (latest, mark) => (latest && latest.at >= mark.at ? latest : mark),
        undefined,
      );
  }

  /** The scenarios of the requirements a change adds or changes (a removal has none), and how many their latest marks verified. */
  scenarioTally(change: SpecChangeView): ScenarioTally {
    const scenarios = change.deltas.flatMap((delta) =>
      delta.kind === 'remove' ? [] : delta.scenarios,
    );
    return {
      verified: scenarios.filter(
        (scenario) => this.scenarioMark(change, scenario.id)?.outcome === 'verified',
      ).length,
      total: scenarios.length,
    };
  }

  /** The picks that still answer a delta the spec moved past: one made before the spec caught up counts for nothing. */
  outdatedPicks(
    change: SpecChangeView | undefined,
    picks: Readonly<Record<string, DeltaPick>>,
  ): Readonly<Record<string, DeltaPick>> {
    return Object.fromEntries(
      Object.entries(picks).filter(([deltaId]) => change?.outdated.includes(deltaId)),
    );
  }
}
