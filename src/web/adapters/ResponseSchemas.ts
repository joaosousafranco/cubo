import { z } from 'zod';

import type { FailureView } from '#shared/contract/Commands';
import { noticeSchema } from '#shared/contract/Notices';
import type { StaffingCheckView, TaskStartView, TaskView } from '#shared/contract/OfficeSnapshot';
import type { ServerEvent } from '#shared/contract/ServerEvent';
import {
  SLOT_REASONS,
  type SlotsView,
  USAGE_BUCKETS,
  USAGE_PERIODS,
  USAGE_SOURCES,
  type UsageReportView,
} from '#shared/contract/Usage';
import type { TranscriptEntry } from '#shared/kernel/Transcript';

const SERVER_EVENT_TYPES = new Set(['snapshot', 'tasks', 'transcript', 'terminal', 'browser']);

export const failureViewSchema = z.looseObject({ name: z.string(), message: z.string().optional() });

export const commandResultSchema = z.union([
  z.object({ ok: z.literal(true), value: z.unknown() }),
  z.object({ ok: z.literal(false), failure: failureViewSchema }),
]);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

export const transcriptSchema = z.array(
  z.custom<TranscriptEntry>(
    (value) => isRecord(value) && typeof value.id === 'string' && typeof value.kind === 'string',
  ),
);

const count = z.number().nonnegative();
const cacheShare = z.number().min(0).max(1).optional();

/** The office's compactions in a row of the usage report, and the context they freed. */
const compacted = { compactions: count.optional(), freed: count.optional() };

export const usageReportSchema: z.ZodType<UsageReportView> = z.object({
  period: z.enum(USAGE_PERIODS),
  by: z.enum(USAGE_BUCKETS),
  from: z.string(),
  to: z.string(),
  total: count,
  previousTotal: count,
  input: count,
  output: count,
  cachedRead: count,
  cachedWrite: count,
  cacheHitRate: z.number().optional(),
  resent: count,
  compactions: count,
  freed: count,
  delivered: z.object({ count, tokens: count, perTask: z.number().optional() }),
  history: z.array(z.object({ start: z.string(), tokens: count, cacheHitRate: cacheShare })),
  average: count,
  tasks: z.array(
    z.object({
      taskId: z.string(),
      title: z.string(),
      floorId: z.string(),
      agentTypeId: z.string(),
      staffId: z.string().optional(),
      tokens: count,
      cacheHitRate: cacheShare,
      usual: z.number().optional(),
      unusual: z.boolean(),
      ...compacted,
    }),
  ),
  people: z.array(z.object({ staffId: z.string(), tokens: count, cacheHitRate: cacheShare, ...compacted })),
  types: z.array(z.object({ agentTypeId: z.string(), tokens: count, cacheHitRate: cacheShare, ...compacted })),
  sources: z.array(z.object({ kind: z.enum(USAGE_SOURCES), tokens: count, cacheHitRate: cacheShare, ...compacted })),
});

export const slotsSchema: z.ZodType<SlotsView> = z.object({
  slots: count,
  busy: count,
  waiting: count,
  suggested: count,
  reason: z.enum(SLOT_REASONS),
  machine: z.object({ cores: count, memoryGb: count, load: count }),
  usualBusy: z.number().optional(),
  waitedShare: z.number().optional(),
});

export const terminalHistorySchema = z.object({ text: z.string(), seq: z.number() });

export const folderListingSchema = z.object({
  path: z.string(),
  parent: z.string().optional(),
  roots: z.array(z.string()),
  folders: z.array(z.object({ name: z.string(), path: z.string() })),
});

const taskSchema = z.custom<TaskView>(
  (value) => isRecord(value) && typeof value.id === 'string' && typeof value.floorId === 'string',
);

const startedTaskSchema = z.object({
  task: taskSchema,
  outcome: z.enum(['assigned', 'hired', 'queued']),
  staffName: z.string().optional(),
});

export const taskStartSchema: z.ZodType<TaskStartView> = startedTaskSchema.extend({
  also: z.array(startedTaskSchema),
  notStarted: z.array(z.object({ name: z.string(), failure: failureViewSchema })),
});

export const staffingCheckSchema: z.ZodType<StaffingCheckView> = z.object({
  agentTypeId: z.string(),
  decision: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('assign'), staffId: z.string(), staffName: z.string() }),
    z.object({ kind: z.literal('hire'), name: z.string(), departmentName: z.string(), newDepartment: z.boolean() }),
    z.object({ kind: z.literal('queue'), staffId: z.string().optional(), staffName: z.string().optional() }),
  ]),
  ofType: z.number(),
  ofTypeWorking: z.number(),
  peopleWorking: z.number(),
  limit: z.number(),
});

/** A notice is read in full, since its toast reads its fields; the other events are trusted as the server sent them. */
export const serverEventSchema = z.custom<ServerEvent>(
  (value) =>
    isRecord(value) &&
    typeof value.type === 'string' &&
    (value.type === 'notice' ? noticeSchema.safeParse(value.notice).success : SERVER_EVENT_TYPES.has(value.type)),
);

/** The failure the server described, wherever the HTTP client tucked it away. */
export function failureViewIn(value: unknown): FailureView | undefined {
  if (!isRecord(value) || Object.getPrototypeOf(value) !== Object.prototype) return undefined;
  const direct = failureViewSchema.safeParse(value);
  if (direct.success) return direct.data;
  return failureViewIn(value.error);
}
