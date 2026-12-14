import type { OfficeSnapshot, TaskView } from '#shared/contract/OfficeSnapshot';

/** Who works on a task now: its open sub-tasks, each with its person. */
export function onItNow(snapshot: Pick<OfficeSnapshot, 'tasks'>, task: TaskView): readonly TaskView[] {
  return snapshot.tasks.filter((other) => other.parentTaskId === task.id && other.status !== 'closed');
}

/** The message that asks a task's lead to wrap up, so the work comes to review. */
export const FINISH_MESSAGE =
  '[Review] Please wrap up: finish what is in progress, commit it if you work on a branch, and reply with a short summary of what you did, what you checked and anything left open.';
