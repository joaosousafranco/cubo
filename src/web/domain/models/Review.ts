import type { OfficeSnapshot, TaskView } from '#shared/contract/OfficeSnapshot';
import { TASK_OUTCOMES, type TaskOutcome } from '#shared/kernel/Review';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** Packets waiting for the user: idle tasks of their own whose work is done, nothing asked, the oldest first. */
export function waitingPackets(snapshot: Pick<OfficeSnapshot, 'tasks'>): readonly TaskView[] {
  return snapshot.tasks
    .filter(
      (task) =>
        task.review && task.status === 'idle' && !task.parentTaskId && !task.following && !task.needsReply?.length,
    )
    .sort((a, b) => a.review!.since.localeCompare(b.review!.since));
}

/** Pull requests the office follows until their branch reaches the base, the newest first. */
export function followedPullRequests(snapshot: Pick<OfficeSnapshot, 'tasks'>): readonly TaskView[] {
  return snapshot.tasks
    .filter((task) => task.following && !task.outcome)
    .sort((a, b) => b.following!.since.localeCompare(a.following!.since));
}

export type WeekOutcomes = Readonly<Record<TaskOutcome, number>>;

/** How the week's work ended: delivered, kept and dropped in the last seven days. */
export function thisWeek(snapshot: Pick<OfficeSnapshot, 'tasks'>, now: number): WeekOutcomes {
  const counts = { delivered: 0, kept: 0, dropped: 0 };
  for (const task of snapshot.tasks) {
    if (task.outcome && task.closedAt && now - Date.parse(task.closedAt) <= WEEK_MS) counts[task.outcome] += 1;
  }
  return counts;
}

export const OUTCOMES = TASK_OUTCOMES;

/** A comment on a line of the changes, for the lead. */
export type LineComment = { readonly path: string; readonly line: number; readonly text: string };

export const commentKey = (path: string, line: number) => `${path}:${line}`;

/** The comments as one message for the lead, file by file in line order, with what the user added. */
export function commentsMessage(comments: readonly LineComment[], note: string): string {
  const sorted = [...comments].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  const lines = sorted.map((comment) => `- ${comment.path}, line ${comment.line}: ${comment.text.trim()}`);
  const words = note.trim();
  return ['[Review] Changes requested.', ...(words ? [words] : []), ...lines].join('\n');
}

/** Where a race's attempt stands. */
export type AttemptState = 'review' | 'working' | TaskOutcome;

/** A race's attempts in order, each with where it stands: ready for review, still working, or how it ended. */
export function raceAttempts(
  snapshot: Pick<OfficeSnapshot, 'tasks'>,
  raceId: string,
): readonly { readonly task: TaskView; readonly state: AttemptState }[] {
  return snapshot.tasks
    .filter((task) => task.race?.id === raceId)
    .sort((a, b) => a.race!.attempt - b.race!.attempt)
    .map((task) => ({ task, state: task.outcome ?? (task.review && task.status === 'idle' ? 'review' : 'working') }));
}
