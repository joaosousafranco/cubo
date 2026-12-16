import type { OfficeSnapshot, StaffMemberView } from '#shared/contract/OfficeSnapshot';

import { latestChatOf } from './PersonContext';
import { currentTaskOf, needsReply, taskById } from './Selectors';
import { colleaguesAwaited, workerName } from './TaskTree';

/** How a bubble looks: at work, asking for the user's hand, done, failed, or just hired. */
export type BubbleTone = 'work' | 'hand' | 'done' | 'failed' | 'new';

/** What a person's bubble says, as a text key and its values; the drawing words it in the user's language. */
export type PersonBubble =
  | { readonly tone: 'work'; readonly says: 'thinking' }
  | { readonly tone: 'work'; readonly says: 'compacting' }
  | { readonly tone: 'work'; readonly says: 'step'; readonly step: string }
  | { readonly tone: 'work'; readonly says: 'operation'; readonly operation: string }
  | { readonly tone: 'work'; readonly says: 'nextRound'; readonly at: string }
  | { readonly tone: 'work'; readonly says: 'waitingFor'; readonly who: string }
  | { readonly tone: 'hand'; readonly says: 'approve'; readonly title: string }
  | { readonly tone: 'hand'; readonly says: 'question' | 'needsYou' }
  | { readonly tone: 'done'; readonly says: 'done' }
  | { readonly tone: 'failed'; readonly says: 'failed' }
  | { readonly tone: 'new'; readonly says: 'new' };

/** How long a person the office hired by itself shows as just hired. */
export const NEW_HIRE_MS = 10 * 60_000;

/**
 * The bubble over a person at their desk, from their most pressing open task: the operation they are on (or their plan's
 * step), what they need from the user, who they wait for, when their repeating task runs next, or that their work is done
 * and waits for the user's review. Nobody in the lounge has one,
 * nor does a person whose task is only queued.
 */
export function personBubble(snapshot: OfficeSnapshot, person: StaffMemberView, now: number): PersonBubble | undefined {
  const task = currentTaskOf(snapshot, person.id);
  const justHired = person.autoHired && now - Date.parse(person.hiredAt) < NEW_HIRE_MS;
  switch (task?.status) {
    case 'starting':
    case 'working': {
      const step = task.plan.find((item) => item.status === 'in_progress');
      if (justHired) return { tone: 'new', says: 'new' };
      if (task.compacting) return { tone: 'work', says: 'compacting' };
      if (task.operation && task.doing !== 'thinking') {
        return { tone: 'work', says: 'operation', operation: task.operation.replace(/`/g, '') };
      }
      return step ? { tone: 'work', says: 'step', step: step.content } : { tone: 'work', says: 'thinking' };
    }
    case 'waiting':
      return task.pendingPermission && !task.pendingPermission.question
        ? { tone: 'hand', says: 'approve', title: task.pendingPermission.title }
        : { tone: 'hand', says: 'question' };
    case 'failed':
      return { tone: 'failed', says: 'failed' };
    case 'idle': {
      if (needsReply(task)) return { tone: 'hand', says: 'needsYou' };
      const helpers = colleaguesAwaited(snapshot, task);
      if (helpers.length > 0) return { tone: 'work', says: 'waitingFor', who: helpers.join(', ') };
      const parent = taskById(snapshot, task.parentTaskId);
      if (parent) return { tone: 'work', says: 'waitingFor', who: workerName(snapshot, parent) };
      const next = task.repeat?.paused ? undefined : task.repeat?.nextRunAt;
      if (next && !task.review) return { tone: 'work', says: 'nextRound', at: next };
      return { tone: 'done', says: 'done' };
    }
    default:
      if (!task && latestChatOf(snapshot, person.id)?.compacting) return { tone: 'work', says: 'compacting' };
      return justHired && !task ? { tone: 'new', says: 'new' } : undefined;
  }
}
