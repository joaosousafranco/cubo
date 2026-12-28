import type { Notice } from '@cubo/contract/contract/Notices';
import type {
  OfficeSnapshot,
  PermissionRequestView,
  RuleView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { EventTriggerProposalView } from '@cubo/contract/kernel/EventSources';
import type { DisplayState } from '@cubo/contract/kernel/TaskStates';
import type {
  ToolProposalView,
  ToolProposalViewState,
} from '@cubo/contract/kernel/ToolsForScripts';

import type { OfficeSelectors } from './OfficeSelectors';
import type { Review } from './Review';
import type { SentenceRules } from './SentenceRules';

/** One person's request inside a group of identical ones. */
export type Ask = { readonly task: TaskView; readonly request: PermissionRequestView };

/** Something that blocks someone until you decide. Identical requests are one row. */
export type Decision =
  | {
      readonly kind: 'permission';
      readonly titleCut?: number;
      readonly key: string;
      readonly title: string;
      readonly detail?: string;
      readonly detailCut?: number;
      readonly detailCutAt?: number;
      readonly partlyUnread?: true;
      readonly linkAddress?: string;
      readonly formAddress?: string;
      readonly pageAddress?: string;
      readonly pageUnread?: true;
      readonly otherTitle?: true;
      readonly asks: readonly Ask[];
      readonly since: string;
    }
  | {
      readonly kind: 'question';
      readonly key: string;
      readonly task: TaskView;
      /** What the task needs: a question or the user's playbook step. */
      readonly display: Extract<DisplayState, { state: 'needsYou' }>;
      readonly since: string;
    }
  | {
      readonly kind: 'failed';
      readonly key: string;
      readonly task: TaskView;
      readonly since: string;
    }
  | {
      readonly kind: 'proposal';
      readonly key: string;
      readonly task: TaskView;
      readonly proposal: EventTriggerProposalView;
      readonly since: string;
    }
  | {
      readonly kind: 'rule';
      readonly key: string;
      readonly rule: RuleView;
      readonly since: string;
    }
  | {
      readonly kind: 'tool';
      readonly key: string;
      readonly proposal: ToolProposalView;
      readonly since: string;
    };

/** Notices of the office looking after itself, kept apart from the updates. */
const HEALTH_KINDS: readonly Notice['kind'][] = [
  'health',
  'taskFailed',
  'eventTriggerRemoved',
  'eventSourceRefused',
  'eventSourceBadSignature',
  'eventSourcePaused',
];

/** Notices that need a decision: the toast shows only these. */
const DECISION_KINDS: readonly Notice['kind'][] = ['needsYou', 'taskFailed'];

/** The states of a tool proposal that wait for you: undecided, or approved and failed, until you answer it again. */
const WAITING_TOOL_STATES: readonly ToolProposalViewState[] = [
  'pending',
  'cannot-install',
  'failed',
];

const STANDING =
  /\b(always|never|from now on|every time|each time|whenever|in future|going forward|don'?t ever|do not ever)\b|\b(sempre|nunca|daqui para a frente|de agora em diante|sempre que|da próxima vez)\b/i;

/** How much the bell asks of the user: an error went wrong, a warning wants them. */
export type Tone = 'error' | 'warning';

/** What the bell shows: only the decisions waiting, and the gravest tone among them. */
export type Bell = { readonly decisions: number; readonly tone?: Tone };

/** What waits on the user: decisions, notices and the bell. */
export class Attention {
  constructor(
    private readonly selectors: OfficeSelectors,
    private readonly review: Review,
    private readonly sentences: SentenceRules,
  ) {}

  /**
   * The same request, whoever makes it: the office's digest of all it holds of it, as two cards may read alike and not
   * be. One the office gave no digest has a row of its own.
   */
  askKey({ id, digest }: Pick<PermissionRequestView, 'id' | 'digest'>): string {
    return `permission:${digest ?? id}`;
  }

  /** Whether a tool proposal waits for you: a failed install does not once a newer proposal replaced it. */
  waitingTool({ state, replaced }: Pick<ToolProposalView, 'state' | 'replaced'>): boolean {
    return !replaced && WAITING_TOOL_STATES.includes(state);
  }

  /**
   * Everything that blocks someone, the newest first, as the floor's rail lists it: permissions (identical ones as one row), the other tasks that
   * need you (a question, its agent's own or its reply's, your playbook step, a message), failed tasks, proposed rules and the tools agents
   * propose. Closed tasks never block anyone; the floor director's desk does only while it asks for a permission or a reply.
   */
  decisions(
    snapshot: Pick<
      OfficeSnapshot,
      'tasks' | 'rules' | 'eventTriggerProposals' | 'toolProposals' | 'sentenceRules'
    >,
  ): readonly Decision[] {
    const open = snapshot.tasks.filter((task) => task.status !== 'closed');
    const groups = new Map<string, Ask[]>();
    for (const task of open) {
      const request = task.pendingPermission;
      if (!request || request.question) continue;
      const key = this.askKey(request);
      groups.set(key, [...(groups.get(key) ?? []), { task, request }]);
    }
    const permissions: Decision[] = [...groups].map(([key, asks]) => {
      const since = asks.map((ask) => ask.request.requestedAt).sort()[0]!;
      // A request rules were not fully checked for holds all of its text: the row is allowed with it, so it shows it.
      const { request } = asks.find((ask) => ask.request.review?.unchecked) ?? asks[0]!;
      const { title, titleCut, detail, detailCut, detailCutAt, partlyUnread, otherTitle } = request;
      const { linkAddress, formAddress, pageAddress, pageUnread } = request;
      return {
        kind: 'permission',
        key,
        title,
        ...(titleCut ? { titleCut } : {}),
        ...(detail ? { detail } : {}),
        ...(detailCut ? { detailCut } : {}),
        ...(detailCutAt === undefined ? {} : { detailCutAt }),
        ...(partlyUnread ? { partlyUnread } : {}),
        ...(linkAddress ? { linkAddress } : {}),
        ...(formAddress ? { formAddress } : {}),
        ...(pageAddress ? { pageAddress } : {}),
        ...(pageUnread ? { pageUnread } : {}),
        ...(otherTitle ? { otherTitle } : {}),
        asks,
        since,
      };
    });
    const questions: Decision[] = open.flatMap((task) => {
      const display = this.selectors.displayStateOf(snapshot, task);
      if (display.state !== 'needsYou' || display.need === 'approve') return [];
      const since = task.pendingPermission?.requestedAt ?? task.updatedAt;
      return [{ kind: 'question', key: `question:${task.id}`, task, display, since }];
    });
    const failed: Decision[] = open
      .filter((task) => this.selectors.displayStateOf(snapshot, task).state === 'failed')
      .map((task) => ({ kind: 'failed', key: `failed:${task.id}`, task, since: task.updatedAt }));
    const rules: Decision[] = snapshot.rules
      // One the office would refuse waits for nothing: a sentence rule while such rules are not in force.
      .filter((rule) => this.sentences.waits(snapshot, rule))
      .map((rule) => ({ kind: 'rule', key: `rule:${rule.id}`, rule, since: rule.createdAt }));
    const proposals: Decision[] = snapshot.eventTriggerProposals.flatMap((proposal) => {
      const task = open.find((each) => each.id === proposal.taskId);
      if (!task) return [];
      return [
        {
          kind: 'proposal',
          key: `proposal:${proposal.id}`,
          task,
          proposal,
          since: proposal.requestedAt,
        },
      ];
    });
    const tools: Decision[] = snapshot.toolProposals
      .filter((proposal) => this.waitingTool(proposal))
      .map((proposal) => ({
        kind: 'tool',
        key: `tool:${proposal.id}`,
        proposal,
        since: proposal.install?.approvedAt ?? proposal.createdAt,
      }));
    return this.newestFirst([
      ...permissions,
      ...questions,
      ...failed,
      ...proposals,
      ...rules,
      ...tools,
    ]);
  }

  /**
   * The work ready for your review, the packets the Review page lists but the newest first, as the bell lists its decisions:
   * it blocks nobody, so the bell lists it without ringing.
   */
  readyForReview(snapshot: Pick<OfficeSnapshot, 'tasks'>): readonly TaskView[] {
    // Every packet the Review page lists has a review; equal moments keep the office's order.
    return [...this.review.waitingPackets(snapshot)].sort((a, b) =>
      b.review!.since.localeCompare(a.review!.since),
    );
  }

  /**
   * What waits on the user on one floor, the newest first, as the floor's Needs-you rail lists it: its tasks' permissions
   * (only this floor's asks of a request several floors make), the rest of what its tasks need from you, and its failed
   * tasks. Proposed rules and tools wait in the bell alone.
   */
  floorDecisions(
    snapshot: Pick<
      OfficeSnapshot,
      'tasks' | 'rules' | 'eventTriggerProposals' | 'toolProposals' | 'sentenceRules'
    >,
    floorId: string,
  ): readonly Decision[] {
    return this.newestFirst(
      this.decisions(snapshot).flatMap((decision): Decision[] => {
        if (decision.kind === 'rule' || decision.kind === 'tool') return [];
        if (decision.kind !== 'permission')
          return decision.task.floorId === floorId ? [decision] : [];
        const asks = decision.asks.filter((ask) => ask.task.floorId === floorId);
        if (asks.length === 0) return [];
        const since = asks.map((ask) => ask.request.requestedAt).sort()[0]!;
        return [{ ...decision, asks, since }];
      }),
    );
  }

  /** The work ready for your review on one floor, the newest packet first, as the rail lists its decisions above it. */
  floorReady(snapshot: Pick<OfficeSnapshot, 'tasks'>, floorId: string): readonly TaskView[] {
    return this.readyForReview(snapshot).filter((task) => task.floorId === floorId);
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

  /**
   * Counts only the decisions waiting (as `decisions` lists them): updates are read in their own tab and never ring the
   * bell. It counts tasks, as the floor's rail and wall do: identical requests share one row but each asking task counts.
   * A failed task makes it an error; anything else waiting on the user, a warning.
   */
  bellOf(waiting: readonly Decision[]): Bell {
    if (waiting.length === 0) return { decisions: 0 };
    const tone: Tone = waiting.some((decision) => decision.kind === 'failed') ? 'error' : 'warning';
    const decisions = waiting.reduce(
      (sum, decision) => sum + (decision.kind === 'permission' ? decision.asks.length : 1),
      0,
    );
    return { decisions, tone };
  }

  /**
   * How many people need you across the whole office: the distinct people whose open tasks show Needs you, as the tab's
   * title counts them. A desk counts only while it asks; failed tasks and proposed rules never do.
   */
  peopleNeedingYou(snapshot: Pick<OfficeSnapshot, 'tasks'>): number {
    const people = new Set(
      snapshot.tasks
        .filter(
          (task) =>
            task.status !== 'closed' &&
            this.selectors.displayStateOf(snapshot, task).state === 'needsYou',
        )
        .map((task) => task.staffId ?? `task:${task.id}`),
    );
    return people.size;
  }

  /** Whether a notice is of the office looking after itself, kept apart from the updates. */
  isHealth(notice: Notice): boolean {
    return HEALTH_KINDS.includes(notice.kind);
  }

  /** Whether a notice needs a decision: the toast shows only these. */
  isDecisionNotice(notice: Notice): boolean {
    return DECISION_KINDS.includes(notice.kind);
  }

  /** The one order the bell and the rail list decisions in: the newest first. */
  private newestFirst(decisions: readonly Decision[]): readonly Decision[] {
    return [...decisions].sort((a, b) => b.since.localeCompare(a.since));
  }
}
