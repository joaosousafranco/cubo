import type {
  OfficeSnapshot,
  RepeatView,
  RuleView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';

/**
 * Where a repeating task stands: its run is going now, it waits for its next run (`seconds` from now, 0 once due), the user
 * paused it, or it waits for the user (a reply, an approval, a restart) before the next run can start.
 */
export type RepeatPhase =
  | { readonly kind: 'running' }
  | { readonly kind: 'next'; readonly seconds: number }
  | { readonly kind: 'paused' }
  | { readonly kind: 'waitingForYou' };

const RUN = /^\[Scheduled run (\d+)\] ([\s\S]*)$/;
const EVENT_RUN = /^\[Event run (\d+)\] ([\s\S]*)$/;
/** Where the event block starts in an event round's message: the data stays in the transcript, not in the marker. */
const EVENT_DATA = '<<<EVENT DATA';

/** Where repeating tasks and the floor's automations stand. */
export class Repeats {
  /** The task's repeat while the task is open. */
  openRepeat(task: TaskView): TaskView['repeat'] {
    return task.status === 'closed' ? undefined : task.repeat;
  }

  repeatPhase(task: TaskView, now: number): RepeatPhase | undefined {
    const repeat = this.openRepeat(task);
    if (!repeat) return undefined;
    if (repeat.paused) return { kind: 'paused' };
    if (
      task.status === 'waiting' ||
      task.status === 'failed' ||
      (task.needsReply ?? []).length > 0
    ) {
      return { kind: 'waitingForYou' };
    }
    if (!repeat.nextRunAt || task.status === 'working' || task.status === 'starting')
      return { kind: 'running' };
    return {
      kind: 'next',
      seconds: Math.max(0, Math.ceil((Date.parse(repeat.nextRunAt) - now) / 1000)),
    };
  }

  /** A run starts only between turns. */
  canRunNow(task: TaskView): boolean {
    return task.status === 'idle' || task.status === 'stopped';
  }

  /** "1:35", or "1:02:05" past an hour. */
  clockText(seconds: number): string {
    const whole = Math.max(0, Math.floor(seconds));
    const hours = Math.floor(whole / 3600);
    const minutes = Math.floor((whole % 3600) / 60);
    const rest = String(whole % 60).padStart(2, '0');
    return hours > 0
      ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}`
      : `${minutes}:${rest}`;
  }

  /** A run's message, as the conversation marks it: its number and what it asked; `undefined` for any other message. */
  scheduledRun(
    text: string,
  ):
    | { readonly number: number; readonly instruction: string; readonly event: boolean }
    | undefined {
    const event = EVENT_RUN.exec(text);
    if (event) {
      const cut = event[2]!.indexOf(EVENT_DATA);
      return {
        number: Number(event[1]),
        instruction: (cut < 0 ? event[2]! : event[2]!.slice(0, cut)).trimEnd(),
        event: true,
      };
    }
    const match = RUN.exec(text);
    return match ? { number: Number(match[1]), instruction: match[2]!, event: false } : undefined;
  }

  /** The floor's automations: its open tasks that repeat, a task the user gave rather than a colleague's sub-task. */
  automationsOn(snapshot: OfficeSnapshot, floorId: string): TaskView[] {
    return snapshot.tasks
      .filter((task) => task.floorId === floorId && !task.parentTaskId && this.openRepeat(task))
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  /** The checks of the floor's rules a failing-check trigger can watch: the floor's own and every floor's, switched on. */
  floorChecks(snapshot: OfficeSnapshot, floorId: string): RuleView[] {
    return snapshot.rules.filter(
      (rule) =>
        rule.kind === 'check' &&
        !rule.off &&
        (rule.floorId === undefined || rule.floorId === floorId),
    );
  }

  /**
   * The checks the office runs on a task's packet, as the server picks them: switched on, not waiting for the user's OK,
   * for every floor or this one, and for every agent type or the task's. With the agent type not known yet, only the
   * checks for every agent type count.
   */
  checksThatRun(
    snapshot: OfficeSnapshot,
    floorId: string,
    agentTypeId: string | undefined,
  ): RuleView[] {
    return this.floorChecks(snapshot, floorId).filter(
      (rule) =>
        !rule.suggested && (rule.agentTypeId === undefined || rule.agentTypeId === agentTypeId),
    );
  }

  /** What a round that did work usually costs: the median tokens of the rounds kept; `undefined` before any. */
  roundTokens(repeat: RepeatView): number | undefined {
    const tokens = (repeat.rounds ?? []).flatMap((round) =>
      round.tokens === undefined ? [] : [round.tokens],
    );
    if (tokens.length === 0) return undefined;
    const sorted = [...tokens].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
      ? sorted[middle]!
      : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
  }

  /** "09:30" as minutes after midnight; `undefined` for anything else. */
  minutesOf(text: string): number | undefined {
    const match = /^(\d{1,2}):(\d{2})$/.exec(text);
    if (!match) return undefined;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    return hours < 24 && minutes < 60 ? hours * 60 + minutes : undefined;
  }
}
