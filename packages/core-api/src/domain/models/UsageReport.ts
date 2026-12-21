import type {
  UsageBucket,
  UsageFilterOptions,
  UsagePeriod,
  UsageQuery,
  UsageReportView,
  UsageSource,
  UsageTaskView,
} from '@cubo/contract/contract/Usage';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageEntries } from './UsageEntries';

import type { UsageEntry } from './UsageEntry';

const DAY_MS = 24 * 60 * 60 * 1000;

export const PERIOD_DAYS: Readonly<Record<UsagePeriod, number>> = {
  week: 7,
  month: 30,
  quarter: 91,
  year: 365,
};

const DEFAULT_BUCKET: Readonly<Record<UsagePeriod, UsageBucket>> = {
  week: 'day',
  month: 'day',
  quarter: 'week',
  year: 'month',
};

/** A task this far over what its type usually takes is pointed out. */
export const UNUSUAL_FACTOR = 3;
/** How many other tasks of a type it takes to tell what the type usually takes. */
export const USUAL_SAMPLES = 3;

const TOP = 20;

/** What the report needs of a task: whether, when and where it was delivered. */
export type DeliveredTask = {
  readonly id: string;
  readonly floorId: string;
  readonly outcome?: string;
  readonly closedAt?: string;
};
/** Tokens, and what of their input the prompt cache read: input read from it, of all the input sent. */
type Tally = {
  readonly tokens: number;
  readonly read: number;
  readonly fed: number;
  readonly compactions: number;
  readonly freed: number;
};

/** Reports the office's usage over time, by task, agent type and harness. */
@Injectable()
export class UsageReport {
  constructor(private readonly usageEntries: UsageEntries) {}

  private dayNumber(day: string) {
    return Math.round(Date.parse(`${day}T00:00:00.000Z`) / DAY_MS);
  }

  private dayOf(number: number) {
    return new Date(number * DAY_MS).toISOString().slice(0, 10);
  }

  /** The first day of the bucket a day falls in: the day, its week's Monday, or its month's first. */
  bucketStart(day: string, by: UsageBucket): string {
    if (by === 'day') return day;
    if (by === 'month') return `${day.slice(0, 8)}01`;
    const number = this.dayNumber(day);
    // 1970-01-01 was a Thursday: day 0 is three days after a Monday.
    return this.dayOf(number - ((number + 3) % 7));
  }

  private nextBucket(start: string, by: UsageBucket): string {
    if (by === 'day') return this.dayOf(this.dayNumber(start) + 1);
    if (by === 'week') return this.dayOf(this.dayNumber(start) + 7);
    const [year, month] = start.split('-').map(Number);
    return month === 12
      ? `${year! + 1}-01-01`
      : `${year}-${String(month! + 1).padStart(2, '0')}-01`;
  }

  private buckets(from: string, to: string, by: UsageBucket): string[] {
    const starts: string[] = [];
    for (let start = this.bucketStart(from, by); start <= to; start = this.nextBucket(start, by))
      starts.push(start);
    return starts;
  }

  private sum(entries: readonly UsageEntry[], pick: (entry: UsageEntry) => number) {
    return entries.reduce((total, entry) => total + pick(entry), 0);
  }

  private fedOf(entry: UsageEntry) {
    return entry.input + entry.cachedRead + entry.cachedWrite;
  }

  private totalsBy<K extends string>(
    entries: readonly UsageEntry[],
    keyOf: (entry: UsageEntry) => K | undefined,
  ) {
    const totals = new Map<K, Tally>();
    for (const entry of entries) {
      const key = keyOf(entry);
      if (key === undefined) continue;
      const known = totals.get(key);
      totals.set(key, {
        tokens: (known?.tokens ?? 0) + entry.total,
        read: (known?.read ?? 0) + entry.cachedRead,
        fed: (known?.fed ?? 0) + this.fedOf(entry),
        compactions: (known?.compactions ?? 0) + (entry.compactions ?? 0),
        freed: (known?.freed ?? 0) + (entry.freed ?? 0),
      });
    }
    return totals;
  }

  /** A tally's tokens, with the share of its input read from the cache when it sent any, and its compactions when any. */
  private tokensOf(tally: Tally | undefined): {
    tokens: number;
    cacheHitRate?: number;
    compactions?: number;
    freed?: number;
  } {
    if (!tally) return { tokens: 0 };
    return {
      tokens: tally.tokens,
      ...(tally.fed > 0 ? { cacheHitRate: tally.read / tally.fed } : {}),
      ...(tally.compactions > 0 ? { compactions: tally.compactions, freed: tally.freed } : {}),
    };
  }

  private median(values: readonly number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
      ? sorted[middle]!
      : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
  }

  /** Each task's total over everything recorded, and its latest entry for what it is called. */
  private taskTotals(entries: readonly UsageEntry[]) {
    const totals = new Map<string, { entry: UsageEntry; tokens: number }>();
    for (const entry of entries) {
      // Automations and apps are tasks too: only a chat is not one.
      if (entry.subject.kind === 'chat') continue;
      const known = totals.get(entry.subject.id);
      totals.set(entry.subject.id, { entry, tokens: (known?.tokens ?? 0) + entry.total });
    }
    return totals;
  }

  /** What a task of each type usually takes in all: the median of the others, once there are enough of them. */
  private usualFor(
    totals: ReturnType<UsageReport['taskTotals']>,
    taskId: string,
    agentTypeId: string,
  ): number | undefined {
    const others = [...totals]
      .filter(([id, { entry }]) => id !== taskId && entry.subject.agentTypeId === agentTypeId)
      .map(([, { tokens }]) => tokens);
    return others.length >= USUAL_SAMPLES ? this.median(others) : undefined;
  }

  private rank<K extends string>(totals: Map<K, Tally>) {
    return [...totals].sort((a, b) => b[1].tokens - a[1].tokens).slice(0, TOP);
  }

  private modelKey(entry: UsageEntry) {
    return `${entry.harnessId ?? ''}\u0000${entry.modelId ?? ''}`;
  }

  /** Tokens per harness and model; the latest name the harness gave a model wins. */
  private modelTallies(entries: readonly UsageEntry[]) {
    const names = new Map<string, string>();
    for (const entry of entries) {
      if (entry.modelName) names.set(this.modelKey(entry), entry.modelName);
    }
    return this.rank(this.totalsBy(entries, (entry) => this.modelKey(entry))).map(
      ([key, tally]) => {
        const [harnessId, modelId] = key.split('\u0000') as [string, string];
        const modelName = names.get(key);
        return {
          ...(harnessId ? { harnessId } : {}),
          ...(modelId ? { modelId } : {}),
          ...(modelName ? { modelName } : {}),
          ...this.tokensOf(tally),
        };
      },
    );
  }

  /** The harnesses and models that were used, for the filters to offer. */
  private filterOptions(entries: readonly UsageEntry[]): UsageFilterOptions {
    const harnesses = new Set<string>();
    const models = new Map<string, UsageFilterOptions['models'][number]>();
    for (const entry of entries) {
      if (!entry.harnessId) continue;
      harnesses.add(entry.harnessId);
      if (!entry.modelId) continue;
      const key = this.modelKey(entry);
      const name = entry.modelName ?? models.get(key)?.modelName;
      models.set(key, {
        harnessId: entry.harnessId,
        modelId: entry.modelId,
        ...(name ? { modelName: name } : {}),
      });
    }
    return { harnesses: [...harnesses].sort(), models: [...models.values()] };
  }

  /**
   * Where the tokens of a period went: one floor or all; the period before it; tokens per delivered task; what the cache
   * read and what was sent again; history by bucket against the office's own average; and what used them.
   */
  usageReport(
    entries: readonly UsageEntry[],
    tasks: readonly DeliveredTask[],
    query: UsageQuery,
    today: string,
  ): UsageReportView {
    const by = query.by ?? DEFAULT_BUCKET[query.period];
    const days = PERIOD_DAYS[query.period];
    const from = this.dayOf(this.dayNumber(today) - days + 1);
    const before = this.dayOf(this.dayNumber(from) - days);
    const onFloor = entries.filter((entry) => !query.floorId || entry.floorId === query.floorId);
    const filtered = Boolean(query.harnessId || query.modelId);
    const scoped = onFloor.filter(
      (entry) =>
        (!query.harnessId || entry.harnessId === query.harnessId) &&
        (!query.modelId || entry.modelId === query.modelId),
    );
    const inPeriod = scoped.filter((entry) => entry.day >= from && entry.day <= today);
    const previous = scoped.filter((entry) => entry.day >= before && entry.day < from);
    const input = this.sum(inPeriod, (entry) => entry.input);
    const cachedRead = this.sum(inPeriod, (entry) => entry.cachedRead);
    const cachedWrite = this.sum(inPeriod, (entry) => entry.cachedWrite);
    const fed = this.sum(inPeriod, (entry) => this.fedOf(entry));

    const totals = this.taskTotals(scoped);
    const delivered = tasks.filter(
      (task) =>
        task.outcome === 'delivered' &&
        task.closedAt !== undefined &&
        (!filtered || totals.has(task.id)) &&
        this.usageEntries.localDay(task.closedAt) >= from &&
        (!query.floorId || task.floorId === query.floorId),
    );
    const counted = delivered.flatMap((task) => {
      const tokens = totals.get(task.id)?.tokens ?? 0;
      return tokens > 0 ? [tokens] : [];
    });
    const deliveredTokens = counted.reduce((total, tokens) => total + tokens, 0);

    const byBucket = this.totalsBy(inPeriod, (entry) => this.bucketStart(entry.day, by));
    const history = this.buckets(from, today, by).map((start) => ({
      start,
      ...this.tokensOf(byBucket.get(start)),
    }));
    const first = scoped.reduce<string | undefined>(
      (min, entry) => (min && min < entry.day ? min : entry.day),
      undefined,
    );
    const allBuckets = first ? this.buckets(first, today, by).length : 0;
    const average =
      allBuckets > 0 ? Math.round(this.sum(scoped, (entry) => entry.total) / allBuckets) : 0;

    const taskTokens = this.totalsBy(inPeriod, (entry) =>
      entry.subject.kind === 'chat' ? undefined : entry.subject.id,
    );
    const taskViews: UsageTaskView[] = this.rank(taskTokens).map(([taskId, tally]) => {
      const { entry } = totals.get(taskId)!;
      const agentTypeId = entry.subject.agentTypeId ?? '';
      const usual = this.usualFor(totals, taskId, agentTypeId);
      const whole = totals.get(taskId)!.tokens;
      return {
        taskId,
        title: entry.subject.title,
        floorId: entry.floorId,
        agentTypeId,
        ...(entry.subject.staffId ? { staffId: entry.subject.staffId } : {}),
        ...this.tokensOf(tally),
        ...(usual !== undefined ? { usual } : {}),
        unusual: usual !== undefined && usual > 0 && whole > usual * UNUSUAL_FACTOR,
      };
    });

    return {
      period: query.period,
      by,
      from,
      to: today,
      total: this.sum(inPeriod, (entry) => entry.total),
      previousTotal: this.sum(previous, (entry) => entry.total),
      input,
      output: this.sum(inPeriod, (entry) => entry.output),
      cachedRead,
      cachedWrite,
      ...(fed > 0 ? { cacheHitRate: cachedRead / fed } : {}),
      resent: this.sum(inPeriod, (entry) => entry.resent),
      compactions: this.sum(inPeriod, (entry) => entry.compactions ?? 0),
      freed: this.sum(inPeriod, (entry) => entry.freed ?? 0),
      delivered: {
        count: delivered.length,
        tokens: deliveredTokens,
        // Only the delivered tasks whose tokens were recorded: one from before the ledger, or from a harness that reports none, says nothing.
        ...(counted.length > 0 ? { perTask: Math.round(deliveredTokens / counted.length) } : {}),
      },
      history,
      average,
      tasks: taskViews,
      people: this.rank(this.totalsBy(inPeriod, (entry) => entry.subject.staffId)).map(
        ([staffId, tally]) => ({
          staffId,
          ...this.tokensOf(tally),
        }),
      ),
      types: this.rank(this.totalsBy(inPeriod, (entry) => entry.subject.agentTypeId)).map(
        ([agentTypeId, tally]) => ({
          agentTypeId,
          ...this.tokensOf(tally),
        }),
      ),
      harnesses: this.rank(this.totalsBy(inPeriod, (entry) => entry.harnessId ?? '')).map(
        ([harnessId, tally]) => ({
          ...(harnessId ? { harnessId } : {}),
          ...this.tokensOf(tally),
        }),
      ),
      models: this.modelTallies(inPeriod),
      filters: this.filterOptions(
        onFloor.filter((entry) => entry.day >= from && entry.day <= today),
      ),
      sources: this.rank(this.totalsBy<UsageSource>(inPeriod, (entry) => entry.subject.kind)).map(
        ([kind, tally]) => ({
          kind,
          ...this.tokensOf(tally),
        }),
      ),
    };
  }
}
