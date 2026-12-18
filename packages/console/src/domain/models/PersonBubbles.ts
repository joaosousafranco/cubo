import type { OfficeSnapshot, StaffMemberView } from '@cubo/contract/contract/OfficeSnapshot';

import type { OfficeSelectors } from './OfficeSelectors';
import { NEW_HIRE_MS, type PersonBubble } from './PersonBubble';
import type { PersonContexts } from './PersonContexts';
import type { TaskTree } from './TaskTree';

/** The bubble over a person at their desk. */
export class PersonBubbles {
  constructor(
    private readonly selectors: OfficeSelectors,
    private readonly taskTree: TaskTree,
    private readonly personContexts: PersonContexts,
  ) {}

  /**
   * The bubble over a person at their desk, from their most pressing open task: the operation they are on (or their plan's
   * step), what they need from the user, who they wait for, when their repeating task runs next, or that their work is done
   * and waits for the user's review. Nobody in the lounge has one,
   * nor does a person whose task is only queued.
   */
  personBubble(
    snapshot: OfficeSnapshot,
    person: StaffMemberView,
    now: number,
  ): PersonBubble | undefined {
    const task = this.selectors.currentTaskOf(snapshot, person.id);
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
        return step
          ? { tone: 'work', says: 'step', step: step.content }
          : { tone: 'work', says: 'thinking' };
      }
      case 'waiting':
        return task.pendingPermission && !task.pendingPermission.question
          ? { tone: 'hand', says: 'approve', title: task.pendingPermission.title }
          : { tone: 'hand', says: 'question' };
      case 'failed':
        return { tone: 'failed', says: 'failed' };
      case 'idle': {
        if (this.selectors.needsReply(task)) return { tone: 'hand', says: 'needsYou' };
        const helpers = this.taskTree.colleaguesAwaited(snapshot, task);
        if (helpers.length > 0)
          return { tone: 'work', says: 'waitingFor', who: helpers.join(', ') };
        const parent = this.selectors.taskById(snapshot, task.parentTaskId);
        if (parent)
          return {
            tone: 'work',
            says: 'waitingFor',
            who: this.taskTree.workerName(snapshot, parent),
          };
        const next = task.repeat?.paused ? undefined : task.repeat?.nextRunAt;
        if (next && !task.review) return { tone: 'work', says: 'nextRound', at: next };
        return { tone: 'done', says: 'done' };
      }
      default:
        if (!task && this.personContexts.latestChatOf(snapshot, person.id)?.compacting)
          return { tone: 'work', says: 'compacting' };
        return justHired && !task ? { tone: 'new', says: 'new' } : undefined;
    }
  }
}
