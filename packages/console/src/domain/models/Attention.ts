import type { Notice } from '@cubo/contract/contract/Notices';
import type {
  OfficeSnapshot,
  PermissionRequestView,
  RuleView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';

import type { OfficeSelectors } from './OfficeSelectors';

/** One person's request inside a group of identical ones. */
export type Ask = { readonly task: TaskView; readonly request: PermissionRequestView };

/** Something that blocks someone until you decide. Identical requests are one row. */
export type Decision =
  | {
      readonly kind: 'permission';
      readonly key: string;
      readonly title: string;
      readonly detail?: string;
      readonly asks: readonly Ask[];
      readonly since: string;
    }
  | {
      readonly kind: 'question';
      readonly key: string;
      readonly task: TaskView;
      readonly since: string;
    }
  | {
      readonly kind: 'failed';
      readonly key: string;
      readonly task: TaskView;
      readonly since: string;
    }
  | {
      readonly kind: 'rule';
      readonly key: string;
      readonly rule: RuleView;
      readonly since: string;
    };

/** Notices of the office looking after itself, kept apart from the updates. */
const HEALTH_KINDS: readonly Notice['kind'][] = ['health', 'taskFailed'];

/** Notices that need a decision: the toast shows only these. */
const DECISION_KINDS: readonly Notice['kind'][] = ['needsYou', 'taskFailed'];

const STANDING =
  /\b(always|never|from now on|every time|each time|whenever|in future|going forward|don'?t ever|do not ever)\b|\b(sempre|nunca|daqui para a frente|de agora em diante|sempre que|da próxima vez)\b/i;

/** How much a notice asks of the user: an error went wrong, a warning wants them, anything else is to read. */
export type Tone = 'error' | 'warning' | 'info';

/** What the bell shows: decisions waiting, unread notices, and the gravest tone among them. */
export type Bell = { readonly decisions: number; readonly unread: number; readonly tone?: Tone };

const TONES: readonly Tone[] = ['error', 'warning', 'info'];

/** What waits on the user: decisions, notices and the bell. */
export class Attention {
  constructor(private readonly selectors: OfficeSelectors) {}

  /** The same request, whoever makes it: its words and its detail, whatever the spacing. */
  askKey(request: Pick<PermissionRequestView, 'title' | 'detail'>): string {
    return `permission:${this.words(request.title).toLowerCase()}\n${this.words(request.detail ?? '')}`;
  }

  /**
   * Everything that blocks someone, the longest waiting first: requests (identical ones as one row), questions to answer,
   * failed tasks and proposed rules. Closed tasks never block anyone.
   */
  decisions(snapshot: Pick<OfficeSnapshot, 'tasks' | 'rules'>): readonly Decision[] {
    const open = snapshot.tasks.filter((task) => task.status !== 'closed');
    const groups = new Map<string, Ask[]>();
    for (const task of open) {
      const request = task.pendingPermission;
      if (!request) continue;
      const key = this.askKey(request);
      groups.set(key, [...(groups.get(key) ?? []), { task, request }]);
    }
    const permissions: Decision[] = [...groups].map(([key, asks]) => {
      const since = asks.map((ask) => ask.request.requestedAt).sort()[0]!;
      const { title, detail } = asks[0]!.request;
      return { kind: 'permission', key, title, ...(detail ? { detail } : {}), asks, since };
    });
    const questions: Decision[] = open
      .filter((task) => !task.pendingPermission && this.selectors.needsReply(task))
      .map((task) => ({
        kind: 'question',
        key: `question:${task.id}`,
        task,
        since: task.updatedAt,
      }));
    const failed: Decision[] = open
      .filter((task) => task.status === 'failed')
      .map((task) => ({ kind: 'failed', key: `failed:${task.id}`, task, since: task.updatedAt }));
    const rules: Decision[] = snapshot.rules
      .filter((rule) => rule.suggested)
      .map((rule) => ({ kind: 'rule', key: `rule:${rule.id}`, rule, since: rule.createdAt }));
    return [...permissions, ...questions, ...failed, ...rules].sort((a, b) =>
      a.since.localeCompare(b.since),
    );
  }

  /** How many people and tasks wait on a request: the same person can ask on more than one task. */
  askers(asks: readonly Ask[]): { readonly people: number; readonly tasks: number } {
    const people = new Set(asks.map((ask) => ask.task.staffId ?? `task:${ask.task.id}`));
    return { people: people.size, tasks: asks.length };
  }

  /** Whole minutes since a moment, never below zero. */
  minutesSince(at: string, now: number): number {
    return Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
  }

  /** A reply that reads like an instruction for good, not for this one time: worth offering as a rule. */
  soundsStanding(text: string): boolean {
    return STANDING.test(text);
  }

  noticeTone(notice: Notice): Tone {
    if (notice.kind === 'taskFailed' || (notice.kind === 'playbook' && notice.event === 'blocked'))
      return 'error';
    if (notice.kind === 'needsYou' || (notice.kind === 'playbook' && notice.event === 'yourStep'))
      return 'warning';
    return 'info';
  }

  /**
   * Counts the decisions waiting and the notices not read yet. A notice asking for a decision that still waits is counted
   * once, as the decision. A failed task makes it an error; anything else waiting on the user, a warning.
   */
  bellOf(snapshot: Pick<OfficeSnapshot, 'tasks' | 'rules' | 'notices'>): Bell {
    const waiting = this.decisions(snapshot);
    const deciding = new Set(waiting.flatMap((decision) => this.tasksOf(decision)));
    const unread = snapshot.notices.filter(
      (notice) =>
        !notice.read &&
        !(this.isDecisionNotice(notice) && 'taskId' in notice && deciding.has(notice.taskId)),
    );
    const tones = new Set<Tone>([
      ...waiting.map((decision): Tone => (decision.kind === 'failed' ? 'error' : 'warning')),
      ...unread.map((notice) => this.noticeTone(notice)),
    ]);
    const tone = TONES.find((each) => tones.has(each));
    return { decisions: waiting.length, unread: unread.length, ...(tone ? { tone } : {}) };
  }

  /** Whether a notice is of the office looking after itself, kept apart from the updates. */
  isHealth(notice: Notice): boolean {
    return HEALTH_KINDS.includes(notice.kind);
  }

  /** Whether a notice needs a decision: the toast shows only these. */
  isDecisionNotice(notice: Notice): boolean {
    return DECISION_KINDS.includes(notice.kind);
  }

  private words(text: string): string {
    return text.trim().replace(/\s+/g, ' ');
  }

  private tasksOf(decision: Decision): readonly string[] {
    return decision.kind === 'permission'
      ? decision.asks.map((ask) => ask.task.id)
      : decision.kind === 'rule'
        ? []
        : [decision.task.id];
  }
}
