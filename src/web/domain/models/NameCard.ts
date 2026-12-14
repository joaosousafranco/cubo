import type { OfficeSnapshot, StaffMemberView, TaskStatusView } from '#shared/contract/OfficeSnapshot';

import { currentTaskOf, helpingOn, needsReply, taskById } from './Selectors';
import { workerName } from './TaskTree';

/** How a name card's task line is tinted: at work, needing the user, done, failed, or quiet (queued or stopped). */
export type CardTone = 'work' | 'hand' | 'done' | 'failed' | 'quiet';

/**
 * The line under a person's name: on a main task, its short name; on a sub-task, only whom they report to (the lead whose
 * task it is part of). Its tint says where their task stands.
 */
export type NameCard =
  | { readonly tone: CardTone; readonly title: string }
  | { readonly tone: CardTone; readonly reportsTo: string };

const TONE: Readonly<Record<TaskStatusView, CardTone>> = {
  queued: 'quiet',
  starting: 'work',
  working: 'work',
  waiting: 'hand',
  idle: 'done',
  stopped: 'quiet',
  failed: 'failed',
  closed: 'quiet',
};

/**
 * The line on a person's name card, from their most pressing open task, else the task they still help on with their part
 * done; nobody without either has a line.
 */
export function nameCard(snapshot: OfficeSnapshot, person: StaffMemberView): NameCard | undefined {
  const task = currentTaskOf(snapshot, person.id) ?? helpingOn(snapshot, person.id);
  if (!task) return undefined;
  const parent = taskById(snapshot, task.parentTaskId);
  const tone = needsReply(task) ? 'hand' : TONE[task.status];
  return parent ? { tone, reportsTo: workerName(snapshot, parent) } : { tone, title: task.title };
}
