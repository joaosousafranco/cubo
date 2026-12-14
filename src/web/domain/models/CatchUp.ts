import type { Notice } from '#shared/contract/Notices';
import type { OfficeSnapshot, TaskView } from '#shared/contract/OfficeSnapshot';
import type { UsageReportView } from '#shared/contract/Usage';

import { type Decision, decisions } from './Attention';
import { automationsOn } from './Repeats';
import { waitingPackets } from './Review';

/** How far back a catch-up looks: since you last left the office, the last four hours, or the last day. */
export const CATCH_UP_RANGES = ['left', 'hours', 'day'] as const;

export type CatchUpRange = (typeof CATCH_UP_RANGES)[number];

/** Where the browser keeps when you last left the office. */
export const LEFT_AT_KEY = 'cubo.leftAt';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** The moment a catch-up starts from; "since you left" without a known leaving looks back a day. */
export function sinceOf(range: CatchUpRange, now: number, leftAt: string | null): number {
  if (range === 'hours') return now - 4 * HOUR_MS;
  const left = leftAt === null ? Number.NaN : Date.parse(leftAt);
  return range === 'left' && left < now ? left : now - DAY_MS;
}

/** Something that waits for you now, whenever it started. */
export type Waiting =
  | { readonly kind: 'decision'; readonly decision: Exclude<Decision, { kind: 'failed' }> }
  | { readonly kind: 'packet'; readonly task: TaskView }
  | { readonly kind: 'playbook'; readonly task: TaskView };

/** An automation's rounds since then. */
export type Loop = {
  readonly task: TaskView;
  readonly worked: number;
  readonly quiet: number;
  readonly missed: number;
  readonly tokens: number;
};

export type Problem =
  | { readonly kind: 'failed'; readonly task: TaskView }
  | { readonly kind: 'restarted'; readonly notice: Notice & { readonly kind: 'health' } };

export type CatchUp = {
  readonly waiting: readonly Waiting[];
  /** Work that ended since then: delivered, kept or dropped, the latest first. */
  readonly ended: readonly TaskView[];
  readonly loops: readonly Loop[];
  readonly problems: readonly Problem[];
};

const isHealthNotice = (notice: Notice): notice is Notice & { readonly kind: 'health' } => notice.kind === 'health';

function decisionOnFloor(decision: Decision, onFloor: (floorId: string | undefined) => boolean): boolean {
  switch (decision.kind) {
    case 'permission':
      return decision.asks.some((ask) => onFloor(ask.task.floorId));
    case 'rule':
      return decision.rule.floorId === undefined || onFloor(decision.rule.floorId);
    default:
      return onFloor(decision.task.floorId);
  }
}

/**
 * What happened since a moment, written from what the office keeps: what waits for you now, the work that ended, the
 * automations' rounds and what went wrong. Narrowed to one floor when given; the office's restarts concern every floor.
 */
export function catchUp(snapshot: OfficeSnapshot, since: number, floorId?: string): CatchUp {
  const onFloor = (id: string | undefined) => floorId === undefined || id === floorId;
  const after = (at: string | undefined) => at !== undefined && Date.parse(at) >= since;
  const open = snapshot.tasks.filter((task) => task.status !== 'closed' && onFloor(task.floorId));
  const waiting: Waiting[] = [
    ...decisions(snapshot).flatMap((decision): Waiting[] =>
      decision.kind !== 'failed' && decisionOnFloor(decision, onFloor) ? [{ kind: 'decision', decision }] : [],
    ),
    ...waitingPackets(snapshot)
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
    automationsOn(snapshot, id).flatMap((task): Loop[] => {
      const rounds = (task.repeat!.rounds ?? []).filter((round) => after(round.at));
      if (rounds.length === 0) return [];
      const count = (outcome: string) => rounds.filter((round) => round.outcome === outcome).length;
      const tokens = rounds.reduce((sum, round) => sum + (round.tokens ?? 0), 0);
      return [{ task, worked: count('worked'), quiet: count('quiet'), missed: count('missed'), tokens }];
    }),
  );
  const problems: Problem[] = [
    ...open
      .filter((task) => task.status === 'failed' && after(task.updatedAt))
      .map((task): Problem => ({ kind: 'failed', task })),
    ...snapshot.notices
      .filter(isHealthNotice)
      .filter((notice) => after(notice.at))
      .map((notice): Problem => ({ kind: 'restarted', notice })),
  ];
  return { waiting, ended, loops, problems };
}

/** The local day of a moment, as the usage report writes its days. */
function localDay(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The tokens of the days since then, from a report by day, and what a day usually takes. */
export function tokensSince(
  report: UsageReportView,
  since: number,
): { readonly tokens: number; readonly usual: number } {
  const from = localDay(since);
  const tokens = report.history.filter((day) => day.start >= from).reduce((sum, day) => sum + day.tokens, 0);
  return { tokens, usual: report.average };
}
