import type { Notice } from '@cubo/contract/contract/Notices';
import type { OfficeSnapshot, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { UsageReportView } from '@cubo/contract/contract/Usage';

import type { Attention, Decision } from './Attention';
import type { CatchUp, CatchUpRange, Loop, Problem, Waiting } from './CatchUp';
import type { Repeats } from './Repeats';
import type { Review } from './Review';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** What happened in the office since a moment. */
export class CatchUpReport {
  constructor(
    private readonly attention: Attention,
    private readonly repeats: Repeats,
    private readonly review: Review,
  ) {}

  /** The moment a catch-up starts from; "since you left" without a known leaving looks back a day. */
  sinceOf(range: CatchUpRange, now: number, leftAt: string | null): number {
    if (range === 'hours') return now - 4 * HOUR_MS;
    const left = leftAt === null ? Number.NaN : Date.parse(leftAt);
    return range === 'left' && left < now ? left : now - DAY_MS;
  }

  private decisionOnFloor(
    decision: Decision,
    onFloor: (floorId: string | undefined) => boolean,
  ): boolean {
    switch (decision.kind) {
      case 'permission':
        return decision.asks.some((ask) => onFloor(ask.task.floorId));
      case 'rule':
        return decision.rule.floorId === undefined || onFloor(decision.rule.floorId);
      case 'tool':
        return onFloor(decision.proposal.floorId);
      default:
        return onFloor(decision.task.floorId);
    }
  }

  /**
   * What happened since a moment, written from what the office keeps: what waits for you now, the work that ended, the
   * automations' rounds and what went wrong. Narrowed to one floor when given; the office's restarts concern every floor.
   */
  catchUp(snapshot: OfficeSnapshot, since: number, floorId?: string): CatchUp {
    const onFloor = (id: string | undefined) => floorId === undefined || id === floorId;
    const after = (at: string | undefined) => at !== undefined && Date.parse(at) >= since;
    const open = snapshot.tasks.filter((task) => task.status !== 'closed' && onFloor(task.floorId));
    const waiting: Waiting[] = [
      ...this.attention
        .decisions(snapshot)
        .flatMap((decision): Waiting[] =>
          decision.kind !== 'failed' &&
          !this.isPlaybookStep(decision) &&
          this.decisionOnFloor(decision, onFloor)
            ? [{ kind: 'decision', decision }]
            : [],
        ),
      ...this.review
        .waitingPackets(snapshot)
        .filter((task) => onFloor(task.floorId))
        .map((task): Waiting => ({ kind: 'packet', task })),
      ...open
        .filter((task) => task.playbook?.state === 'yourStep' || task.playbook?.state === 'blocked')
        .map((task): Waiting => ({ kind: 'playbook', task })),
    ];
    const endedAt = (task: TaskView) => task.closedAt ?? task.updatedAt;
    const ended = snapshot.tasks
      .filter((task) => task.outcome && onFloor(task.floorId) && after(endedAt(task)))
      .sort((a, b) => endedAt(b).localeCompare(endedAt(a)));
    const floors = floorId === undefined ? snapshot.floors.map((floor) => floor.id) : [floorId];
    const loops = floors.flatMap((id) =>
      this.repeats.automationsOn(snapshot, id).flatMap((task): Loop[] => {
        const rounds = (task.repeat!.rounds ?? []).filter((round) => after(round.at));
        if (rounds.length === 0) return [];
        const count = (outcome: string) =>
          rounds.filter((round) => round.outcome === outcome).length;
        const tokens = rounds.reduce((sum, round) => sum + (round.tokens ?? 0), 0);
        return [
          { task, worked: count('worked'), quiet: count('quiet'), missed: count('missed'), tokens },
        ];
      }),
    );
    const problems: Problem[] = [
      ...open
        .filter((task) => task.status === 'failed' && after(task.updatedAt))
        .map((task): Problem => ({ kind: 'failed', task })),
      ...snapshot.notices
        .filter(
          (notice): notice is Notice & { readonly kind: 'health' } => notice.kind === 'health',
        )
        .filter((notice) => after(notice.at))
        .map((notice): Problem => ({ kind: 'restarted', notice })),
    ];
    return { waiting, ended, loops, problems };
  }
  /** A task at the user's playbook step: the report lists it with the playbooks, not with the decisions. */
  private isPlaybookStep(decision: Decision): boolean {
    return decision.kind === 'question' && decision.display.need === 'step';
  }

  /** The local day of a moment, as the usage report writes its days. */
  private localDay(at: number): string {
    const date = new Date(at);
    const pad = (value: number) => String(value).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  /** The tokens of the days since then, from a report by day, and what a day usually takes. */
  tokensSince(
    report: UsageReportView,
    since: number,
  ): { readonly tokens: number; readonly usual: number } {
    const from = this.localDay(since);
    const tokens = report.history
      .filter((day) => day.start >= from)
      .reduce((sum, day) => sum + day.tokens, 0);
    return { tokens, usual: report.average };
  }
}
