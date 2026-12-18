import type { OfficeSnapshot, TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import type { UsageBucket, UsagePeriod } from '@cubo/contract/contract/Usage';

const USUAL_SAMPLES = 3;

export type TokenRange = { readonly low: number; readonly high: number };

/** Why a queued task is where it is: it goes to a named person, or to the first free person of its type. */
export type QueueReason =
  | { readonly kind: 'alongside'; readonly staffId: string }
  | { readonly kind: 'person'; readonly staffId: string }
  | { readonly kind: 'type'; readonly agentTypeId: string };

export type QueuedTask = {
  readonly task: TaskView;
  readonly reason: QueueReason;
  readonly next: boolean;
};

const ACTIVE = new Set(['starting', 'working', 'waiting']);

/** The buckets worth offering for a period: a week by day, a year by week or month. */
export const BUCKETS_FOR: Readonly<Record<UsagePeriod, readonly UsageBucket[]>> = {
  week: ['day'],
  month: ['day', 'week'],
  quarter: ['week', 'month'],
  year: ['week', 'month'],
};

const BUCKET_FORMAT: Readonly<Record<UsageBucket, Intl.DateTimeFormatOptions>> = {
  day: { day: 'numeric', month: 'short' },
  week: { day: 'numeric', month: 'short' },
  month: { month: 'short', year: '2-digit' },
};

/** How the office's token use reads: counts, shares, what work usually takes, and the queue for a slot. */
export class TokenUsage {
  /** A token count in a few characters: 950, 12k, 1.4M, in the reader's language. */
  formatTokens(tokens: number, language: string): string {
    return new Intl.NumberFormat(language, {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(tokens);
  }

  /** A share as a whole percentage. */
  formatShare(share: number, language: string): string {
    return new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 0 }).format(
      share,
    );
  }

  /** The change from one total to the next, as a share; none when there was nothing before. */
  changeFrom(previous: number, now: number): number | undefined {
    return previous > 0 ? (now - previous) / previous : undefined;
  }

  private quantile(sorted: readonly number[], at: number): number {
    return sorted[Math.min(sorted.length - 1, Math.floor(at * sorted.length))]!;
  }

  /** What a finished task of a type usually took, the middle half of them; none until three have finished. */
  usualRange(snapshot: Pick<OfficeSnapshot, 'tasks'>, agentTypeId: string): TokenRange | undefined {
    const tokens = snapshot.tasks
      .flatMap((task) =>
        task.status === 'closed' && task.agentTypeId === agentTypeId && task.tokens
          ? [task.tokens]
          : [],
      )
      .sort((a, b) => a - b);
    if (tokens.length < USUAL_SAMPLES) return undefined;
    return { low: this.quantile(tokens, 0.25), high: this.quantile(tokens, 0.75) };
  }

  /** What a finished task on the floor usually took, whoever did it, the middle half of them; none until three have finished. */
  usualOnFloor(snapshot: Pick<OfficeSnapshot, 'tasks'>, floorId: string): TokenRange | undefined {
    const tokens = snapshot.tasks
      .flatMap((task) =>
        task.status === 'closed' && task.floorId === floorId && task.tokens ? [task.tokens] : [],
      )
      .sort((a, b) => a - b);
    if (tokens.length < USUAL_SAMPLES) return undefined;
    return { low: this.quantile(tokens, 0.25), high: this.quantile(tokens, 0.75) };
  }

  /**
   * The queue as the office drains it: oldest first. A task for someone already working starts beside their other work, so
   * it does not wait for a slot; the first of the others starts when a slot frees.
   */
  slotQueue(snapshot: Pick<OfficeSnapshot, 'tasks' | 'settings'>): readonly QueuedTask[] {
    const busy = new Set(
      snapshot.tasks.flatMap((task) =>
        task.staffId && ACTIVE.has(task.status) ? [task.staffId] : [],
      ),
    );
    const full = busy.size >= snapshot.settings.maxWorking;
    let nextGiven = false;
    return snapshot.tasks
      .filter((task) => task.status === 'queued')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((task) => {
        const reason: QueueReason = task.staffId
          ? { kind: busy.has(task.staffId) ? 'alongside' : 'person', staffId: task.staffId }
          : { kind: 'type', agentTypeId: task.agentTypeId };
        const waitsForSlot = reason.kind !== 'alongside' && full;
        const next = waitsForSlot && !nextGiven;
        if (next) nextGiven = true;
        return { task, reason, next };
      });
  }

  /** Where a bucket starts, YYYY-MM-DD in local time, as the reader's language writes it. */
  bucketLabel(start: string, by: UsageBucket, language: string): string {
    return new Intl.DateTimeFormat(language, BUCKET_FORMAT[by]).format(
      new Date(`${start}T00:00:00`),
    );
  }
}
