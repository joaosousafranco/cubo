import { z } from 'zod';

export const USAGE_PERIODS = ['week', 'month', 'quarter', 'year'] as const;
export const USAGE_BUCKETS = ['day', 'week', 'month'] as const;

export type UsagePeriod = (typeof USAGE_PERIODS)[number];
export type UsageBucket = (typeof USAGE_BUCKETS)[number];

export const usageQuerySchema = z.object({
  period: z.enum(USAGE_PERIODS).catch('week'),
  by: z.enum(USAGE_BUCKETS).optional().catch(undefined),
  floorId: z.string().min(1).max(100).optional().catch(undefined),
  harnessId: z.string().min(1).max(100).optional().catch(undefined),
  modelId: z.string().min(1).max(200).optional().catch(undefined),
});

export type UsageQuery = z.infer<typeof usageQuerySchema>;

/** A task's tokens in the period, against what a task of its type usually takes. */
export type UsageTaskView = {
  readonly taskId: string;
  readonly title: string;
  readonly floorId: string;
  readonly agentTypeId: string;
  readonly staffId?: string;
  readonly tokens: number;
  /** The share of its input read from the prompt cache in the period; none when it sent no input. */
  readonly cacheHitRate?: number;
  /** What a task of its type usually takes in all, when there are enough others to tell. */
  readonly usual?: number;
  /** Far more than usual: pointed out, never stopped. */
  readonly unusual: boolean;
  /** The office's compactions of its context in the period, and the context they freed. */
  readonly compactions?: number;
  readonly freed?: number;
};

/** What a row of the report used: its tokens, and the share of its input read from the prompt cache when it sent any. */
export type UsageTally<Row> = Row & {
  readonly tokens: number;
  readonly cacheHitRate?: number;
  /** The office's compactions in the row, and the context they freed; left out when there were none. */
  readonly compactions?: number;
  readonly freed?: number;
};

/**
 * A harness and a model of a row of the report. A row with no harness was saved before the office recorded them ("not
 * recorded"); one with a harness and no model ran on the harness's default model.
 */
export type UsageModelRun = {
  readonly harnessId?: string;
  readonly modelId?: string;
  readonly modelName?: string;
};

/** What the filters of the report offer: the harnesses and models used in the period on the floor, whatever is filtered. */
export type UsageFilterOptions = {
  readonly harnesses: readonly string[];
  readonly models: readonly {
    readonly harnessId: string;
    readonly modelId: string;
    readonly modelName?: string;
  }[];
};

/** Where the tokens of a period went, and how they compare with the office's own history. */
export type UsageReportView = {
  readonly period: UsagePeriod;
  readonly by: UsageBucket;
  /** First and last day of the period, as YYYY-MM-DD. */
  readonly from: string;
  readonly to: string;
  readonly total: number;
  /** The period of the same length before this one. */
  readonly previousTotal: number;
  readonly input: number;
  readonly output: number;
  readonly cachedRead: number;
  readonly cachedWrite: number;
  /** The share of input read from the prompt cache; none before anything was read. */
  readonly cacheHitRate?: number;
  /** Input sent again in full on a conversation's later turns, which a warm cache would have read. */
  readonly resent: number;
  /** The office's compactions in the period, and the context they freed where the size after was known. */
  readonly compactions: number;
  readonly freed: number;
  readonly delivered: {
    readonly count: number;
    readonly tokens: number;
    readonly perTask?: number;
  };
  readonly history: readonly UsageTally<{ readonly start: string }>[];
  /** What a bucket usually takes, across everything recorded. */
  readonly average: number;
  readonly tasks: readonly UsageTaskView[];
  readonly people: readonly UsageTally<{ readonly staffId: string }>[];
  readonly types: readonly UsageTally<{ readonly agentTypeId: string }>[];
  readonly sources: readonly UsageTally<{ readonly kind: UsageSource }>[];
  /** Per harness; a row with none (saved before it was recorded) has no `harnessId`. */
  readonly harnesses: readonly UsageTally<{ readonly harnessId?: string }>[];
  readonly models: readonly UsageTally<UsageModelRun>[];
  readonly filters: UsageFilterOptions;
};

export const USAGE_SOURCES = ['task', 'automation', 'app', 'chat'] as const;

export type UsageSource = (typeof USAGE_SOURCES)[number];

/** The office's slots: how many people may work at once, how busy they are, and the count the office suggests. */
export type SlotsView = {
  readonly slots: number;
  readonly busy: number;
  readonly waiting: number;
  readonly suggested: number;
  readonly reason: SlotReason;
  readonly machine: { readonly cores: number; readonly memoryGb: number; readonly load: number };
  /** What usually works at once, and how often tasks waited, over the samples the office took. */
  readonly usualBusy?: number;
  readonly waitedShare?: number;
};

export const SLOT_REASONS = ['learning', 'waits', 'quiet', 'machine', 'fits'] as const;

export type SlotReason = (typeof SLOT_REASONS)[number];
