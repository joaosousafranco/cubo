import type {
  OfficeSnapshot,
  StaffMemberView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { WorkingOn } from '@cubo/contract/kernel/TaskStates';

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
   * The bubble over a person at their desk, from their most pressing open task and the state every view names: at work, the
   * operation they are on (or their plan's step), who they wait for or when their next round runs; otherwise that they
   * need the user and what for, that the work is ready for review or delivered, or that it failed. Nobody in the lounge
   * has one, nor does a person whose task is queued or stopped.
   */
  personBubble(
    snapshot: OfficeSnapshot,
    person: StaffMemberView,
    now: number,
  ): PersonBubble | undefined {
    const task = this.selectors.currentTaskOf(snapshot, person.id);
    const justHired = (this.newUntil(person) ?? now) > now;
    if (!task) {
      if (this.personContexts.latestChatOf(snapshot, person.id)?.compacting)
        return { tone: 'work', says: 'compacting' };
      return justHired ? { tone: 'new', says: 'new' } : undefined;
    }
    const display = this.selectors.displayStateOf(snapshot, task);
    switch (display.state) {
      case 'working':
        return justHired && !display.on
          ? { tone: 'new', says: 'new' }
          : this.workBubble(snapshot, task, display.on);
      case 'needsYou':
        return display.need === 'approve'
          ? { tone: 'hand', says: 'needsYou', need: 'approve', title: display.title }
          : { tone: 'hand', says: 'needsYou', need: display.need };
      case 'readyForReview':
      case 'delivered':
        return { tone: 'done', says: display.state };
      case 'failed':
        return { tone: 'failed', says: 'failed' };
      default:
        return justHired && task.status === 'starting' ? { tone: 'new', says: 'new' } : undefined;
    }
  }

  /**
   * What someone at work is seen doing: who they wait for, their next round, their pull request's merge, that they are
   * finishing, or their operation, step or thought.
   */
  private workBubble(
    snapshot: OfficeSnapshot,
    task: TaskView,
    on: WorkingOn | undefined,
  ): PersonBubble {
    if (on === 'colleagues')
      return {
        tone: 'work',
        says: 'waitingFor',
        who: this.taskTree.colleaguesAwaited(snapshot, task).join(', '),
      };
    const parent = this.selectors.taskById(snapshot, task.parentTaskId);
    if (on === 'lead' && parent)
      return { tone: 'work', says: 'waitingFor', who: this.taskTree.workerName(snapshot, parent) };
    if (on === 'nextRound' && task.repeat?.nextRunAt)
      return { tone: 'work', says: 'nextRound', at: task.repeat.nextRunAt };
    if (on === 'merge') return { tone: 'work', says: 'merging' };
    if (on === 'finishing') return { tone: 'work', says: 'finishing' };
    if (task.compacting) return { tone: 'work', says: 'compacting' };
    if (task.operation && task.doing !== 'thinking')
      return { tone: 'work', says: 'operation', operation: task.operation.replace(/`/g, '') };
    const step =
      on === 'playbook'
        ? task.playbook?.steps[task.playbook.step]?.title
        : task.plan.find((item) => item.status === 'in_progress')?.content;
    return step ? { tone: 'work', says: 'step', step } : { tone: 'work', says: 'thinking' };
  }

  /** When the first of these people still just hired stops being new, so a bubble saying so ends on time; none if nobody is. */
  newHireEndsAt(people: readonly StaffMemberView[], now: number): number | undefined {
    const ends = people.flatMap((person) => {
      const until = this.newUntil(person);
      return until !== undefined && until > now ? [until] : [];
    });
    return ends.length > 0 ? Math.min(...ends) : undefined;
  }

  /** Until when a person the office hired on its own counts as just hired; never for one hired by hand. */
  private newUntil(person: StaffMemberView): number | undefined {
    return person.autoHired ? Date.parse(person.hiredAt) + NEW_HIRE_MS : undefined;
  }
}
