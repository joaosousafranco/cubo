import type { FloorChatView, OfficeSnapshot, TaskView } from '#shared/contract/OfficeSnapshot';
import type { TranscriptEntry } from '#shared/kernel/Transcript';

const closedAt = (task: TaskView) => task.closedAt ?? task.updatedAt;

/** A person's last closed tasks, the latest first. */
export function recentTasksOf(snapshot: Pick<OfficeSnapshot, 'tasks'>, staffId: string, limit = 4): TaskView[] {
  return snapshot.tasks
    .filter((task) => task.staffId === staffId && task.status === 'closed' && !task.parentTaskId)
    .sort((a, b) => closedAt(b).localeCompare(closedAt(a)))
    .slice(0, limit);
}

/** The step of its plan the task is on, when it has one. */
export function currentStep(task: TaskView): string | undefined {
  return task.plan.find((item) => item.status === 'in_progress')?.content;
}

/** The chat the user last had with a person from their card. */
export function latestChatOf(snapshot: Pick<OfficeSnapshot, 'floorChats'>, staffId: string): FloorChatView | undefined {
  return snapshot.floorChats
    .filter((chat) => chat.staffId === staffId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

/** A conversation as a task's brief: what each side said, in order, without the tools and thoughts between. */
export function conversationBrief(
  entries: readonly TranscriptEntry[],
  names: { readonly you: string; readonly person: string },
): string {
  return entries
    .flatMap((entry) =>
      entry.kind === 'user'
        ? [`${names.you}: ${entry.text}`]
        : entry.kind === 'agent'
          ? [`${names.person}: ${entry.text}`]
          : [],
    )
    .join('\n\n');
}

export type Elapsed = { readonly unit: 'minutes' | 'hours' | 'days'; readonly count: number };

/** Minutes as the largest whole unit worth saying. */
export function elapsed(minutes: number): Elapsed {
  if (minutes < 60) return { unit: 'minutes', count: minutes };
  if (minutes < 60 * 24) return { unit: 'hours', count: Math.floor(minutes / 60) };
  return { unit: 'days', count: Math.floor(minutes / (60 * 24)) };
}
