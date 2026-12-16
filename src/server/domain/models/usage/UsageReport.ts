import type {
  UsageBucket,
  UsagePeriod,
  UsageQuery,
  UsageReportView,
  UsageSource,
  UsageTaskView,
} from '#shared/contract/Usage';

import { localDay, type UsageEntry } from './UsageEntry';

const DAY_MS = 24 * 60 * 60 * 1000;

export const PERIOD_DAYS: Readonly<Record<UsagePeriod, number>> = { week: 7, month: 30, quarter: 91, year: 365 };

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

const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00.000Z`) / DAY_MS);
const dayOf = (number: number) => new Date(number * DAY_MS).toISOString().slice(0, 10);

/** The first day of the bucket a day falls in: the day, its week's Monday, or its month's first. */
export function bucketStart(day: string, by: UsageBucket): string {
  if (by === 'day') return day;
  if (by === 'month') return `${day.slice(0, 8)}01`;
  const number = dayNumber(day);
  // 1970-01-01 was a Thursday: day 0 is three days after a Monday.
  return dayOf(number - ((number + 3) % 7));
}

function nextBucket(start: string, by: UsageBucket): string {
  if (by === 'day') return dayOf(dayNumber(start) + 1);
  if (by === 'week') return dayOf(dayNumber(start) + 7);
  const [year, month] = start.split('-').map(Number);
  return month === 12 ? `${year! + 1}-01-01` : `${year}-${String(month! + 1).padStart(2, '0')}-01`;
}

function buckets(from: string, to: string, by: UsageBucket): string[] {
  const starts: string[] = [];
  for (let start = bucketStart(from, by); start <= to; start = nextBucket(start, by)) starts.push(start);
  return starts;
}

const sum = (entries: readonly UsageEntry[], pick: (entry: UsageEntry) => number) =>
  entries.reduce((total, entry) => total + pick(entry), 0);

/** Tokens, and what of their input the prompt cache read: input read from it, of all the input sent. */
type Tally = {
  readonly tokens: number;
  readonly read: number;
  readonly fed: number;
  readonly compactions: number;
  readonly freed: number;
};

const fedOf = (entry: UsageEntry) => entry.input + entry.cachedRead + entry.cachedWrite;

function totalsBy<K extends string>(entries: readonly UsageEntry[], keyOf: (entry: UsageEntry) => K | undefined) {
  const totals = new Map<K, Tally>();
  for (const entry of entries) {
    const key = keyOf(entry);
    if (key === undefined) continue;
    const known = totals.get(key);
    totals.set(key, {
      tokens: (known?.tokens ?? 0) + entry.total,
      read: (known?.read ?? 0) + entry.cachedRead,
      fed: (known?.fed ?? 0) + fedOf(entry),
      compactions: (known?.compactions ?? 0) + (entry.compactions ?? 0),
      freed: (known?.freed ?? 0) + (entry.freed ?? 0),
    });
  }
  return totals;
}

/** A tally's tokens, with the share of its input read from the cache when it sent any, and its compactions when any. */
function tokensOf(tally: Tally | undefined): {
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

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

/** Each task's total over everything recorded, and its latest entry for what it is called. */
function taskTotals(entries: readonly UsageEntry[]) {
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
function usualFor(totals: ReturnType<typeof taskTotals>, taskId: string, agentTypeId: string): number | undefined {
  const others = [...totals]
    .filter(([id, { entry }]) => id !== taskId && entry.subject.agentTypeId === agentTypeId)
    .map(([, { tokens }]) => tokens);
  return others.length >= USUAL_SAMPLES ? median(others) : undefined;
}

function rank<K extends string>(totals: Map<K, Tally>) {
  return [...totals].sort((a, b) => b[1].tokens - a[1].tokens).slice(0, TOP);
}

/**
 * Where the tokens of a period went: one floor or all; the period before it; tokens per delivered task; what the cache
 * read and what was sent again; history by bucket against the office's own average; and what used them.
 */
export function usageReport(
  entries: readonly UsageEntry[],
  tasks: readonly DeliveredTask[],
  query: UsageQuery,
  today: string,
): UsageReportView {
  const by = query.by ?? DEFAULT_BUCKET[query.period];
  const days = PERIOD_DAYS[query.period];
  const from = dayOf(dayNumber(today) - days + 1);
  const before = dayOf(dayNumber(from) - days);
  const scoped = entries.filter((entry) => !query.floorId || entry.floorId === query.floorId);
  const inPeriod = scoped.filter((entry) => entry.day >= from && entry.day <= today);
  const previous = scoped.filter((entry) => entry.day >= before && entry.day < from);
  const input = sum(inPeriod, (entry) => entry.input);
  const cachedRead = sum(inPeriod, (entry) => entry.cachedRead);
  const cachedWrite = sum(inPeriod, (entry) => entry.cachedWrite);
  const fed = sum(inPeriod, fedOf);

  const totals = taskTotals(scoped);
  const delivered = tasks.filter(
    (task) =>
      task.outcome === 'delivered' &&
      task.closedAt !== undefined &&
      localDay(task.closedAt) >= from &&
      (!query.floorId || task.floorId === query.floorId),
  );
  const counted = delivered.flatMap((task) => {
    const tokens = totals.get(task.id)?.tokens ?? 0;
    return tokens > 0 ? [tokens] : [];
  });
  const deliveredTokens = counted.reduce((total, tokens) => total + tokens, 0);

  const byBucket = totalsBy(inPeriod, (entry) => bucketStart(entry.day, by));
  const history = buckets(from, today, by).map((start) => ({ start, ...tokensOf(byBucket.get(start)) }));
  const first = scoped.reduce<string | undefined>(
    (min, entry) => (min && min < entry.day ? min : entry.day),
    undefined,
  );
  const allBuckets = first ? buckets(first, today, by).length : 0;
  const average = allBuckets > 0 ? Math.round(sum(scoped, (entry) => entry.total) / allBuckets) : 0;

  const taskTokens = totalsBy(inPeriod, (entry) => (entry.subject.kind === 'chat' ? undefined : entry.subject.id));
  const taskViews: UsageTaskView[] = rank(taskTokens).map(([taskId, tally]) => {
    const { entry } = totals.get(taskId)!;
    const agentTypeId = entry.subject.agentTypeId ?? '';
    const usual = usualFor(totals, taskId, agentTypeId);
    const whole = totals.get(taskId)!.tokens;
    return {
      taskId,
      title: entry.subject.title,
      floorId: entry.floorId,
      agentTypeId,
      ...(entry.subject.staffId ? { staffId: entry.subject.staffId } : {}),
      ...tokensOf(tally),
      ...(usual !== undefined ? { usual } : {}),
      unusual: usual !== undefined && usual > 0 && whole > usual * UNUSUAL_FACTOR,
    };
  });

  return {
    period: query.period,
    by,
    from,
    to: today,
    total: sum(inPeriod, (entry) => entry.total),
    previousTotal: sum(previous, (entry) => entry.total),
    input,
    output: sum(inPeriod, (entry) => entry.output),
    cachedRead,
    cachedWrite,
    ...(fed > 0 ? { cacheHitRate: cachedRead / fed } : {}),
    resent: sum(inPeriod, (entry) => entry.resent),
    compactions: sum(inPeriod, (entry) => entry.compactions ?? 0),
    freed: sum(inPeriod, (entry) => entry.freed ?? 0),
    delivered: {
      count: delivered.length,
      tokens: deliveredTokens,
      // Only the delivered tasks whose tokens were recorded: one from before the ledger, or from a harness that reports none, says nothing.
      ...(counted.length > 0 ? { perTask: Math.round(deliveredTokens / counted.length) } : {}),
    },
    history,
    average,
    tasks: taskViews,
    people: rank(totalsBy(inPeriod, (entry) => entry.subject.staffId)).map(([staffId, tally]) => ({
      staffId,
      ...tokensOf(tally),
    })),
    types: rank(totalsBy(inPeriod, (entry) => entry.subject.agentTypeId)).map(([agentTypeId, tally]) => ({
      agentTypeId,
      ...tokensOf(tally),
    })),
    sources: rank(totalsBy<UsageSource>(inPeriod, (entry) => entry.subject.kind)).map(([kind, tally]) => ({
      kind,
      ...tokensOf(tally),
    })),
  };
}
