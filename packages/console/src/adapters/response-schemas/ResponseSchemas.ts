import type { FailureView } from '@cubo/contract/contract/Commands';
import { noticeSchema } from '@cubo/contract/contract/Notices';
import type {
  StaffingCheckView,
  TaskStartView,
  TaskView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import {
  SLOT_REASONS,
  type SlotsView,
  USAGE_BUCKETS,
  USAGE_PERIODS,
  USAGE_SOURCES,
  type UsageReportView,
} from '@cubo/contract/contract/Usage';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { z } from 'zod';

const SERVER_EVENT_TYPES = new Set(['snapshot', 'tasks', 'transcript', 'terminal']);

const count = z.number().nonnegative();
const cacheShare = z.number().min(0).max(1).optional();

/** The office's compactions in a row of the usage report, and the context they freed. */
const compacted = { compactions: count.optional(), freed: count.optional() };

/** What the office's answers must look like before the console reads them. */
export class ResponseSchemas {
  readonly failureView = z.looseObject({ name: z.string(), message: z.string().optional() });

  /** The answer of a route that has nothing to say beyond that it did it. */
  readonly done = z.object({});

  readonly commandResult = z.union([
    z.object({ ok: z.literal(true), value: z.unknown() }),
    z.object({ ok: z.literal(false), failure: this.failureView }),
  ]);

  readonly transcript = z.array(
    z.custom<TranscriptEntry>(
      (value) =>
        this.isRecord(value) && typeof value.id === 'string' && typeof value.kind === 'string',
    ),
  );

  readonly usageReport: z.ZodType<UsageReportView> = z.object({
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
    people: z.array(
      z.object({ staffId: z.string(), tokens: count, cacheHitRate: cacheShare, ...compacted }),
    ),
    types: z.array(
      z.object({ agentTypeId: z.string(), tokens: count, cacheHitRate: cacheShare, ...compacted }),
    ),
    sources: z.array(
      z.object({
        kind: z.enum(USAGE_SOURCES),
        tokens: count,
        cacheHitRate: cacheShare,
        ...compacted,
      }),
    ),
    harnesses: z.array(
      z.object({
        harnessId: z.string().optional(),
        tokens: count,
        cacheHitRate: cacheShare,
        ...compacted,
      }),
    ),
    models: z.array(
      z.object({
        harnessId: z.string().optional(),
        modelId: z.string().optional(),
        modelName: z.string().optional(),
        tokens: count,
        cacheHitRate: cacheShare,
        ...compacted,
      }),
    ),
    filters: z.object({
      harnesses: z.array(z.string()),
      models: z.array(
        z.object({
          harnessId: z.string(),
          modelId: z.string(),
          modelName: z.string().optional(),
        }),
      ),
    }),
  });

  readonly slots: z.ZodType<SlotsView> = z.object({
    slots: count,
    busy: count,
    waiting: count,
    suggested: count,
    reason: z.enum(SLOT_REASONS),
    machine: z.object({ cores: count, memoryGb: count, load: count }),
    usualBusy: z.number().optional(),
    waitedShare: z.number().optional(),
  });

  readonly terminalHistory = z.object({ text: z.string(), seq: z.number() });

  readonly scriptText = z.object({ text: z.string() });

  readonly folderListing = z.object({
    path: z.string(),
    parent: z.string().optional(),
    roots: z.array(z.string()),
    folders: z.array(z.object({ name: z.string(), path: z.string() })),
  });

  private readonly task = z.custom<TaskView>(
    (value) =>
      this.isRecord(value) && typeof value.id === 'string' && typeof value.floorId === 'string',
  );

  private readonly startedTask = z.object({
    task: this.task,
    outcome: z.enum(['assigned', 'hired', 'queued']),
    staffName: z.string().optional(),
  });

  readonly taskStart: z.ZodType<TaskStartView> = this.startedTask.extend({
    also: z.array(this.startedTask),
    notStarted: z.array(z.object({ name: z.string(), failure: this.failureView })),
  });

  readonly staffingCheck: z.ZodType<StaffingCheckView> = z.object({
    agentTypeId: z.string(),
    decision: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('assign'), staffId: z.string(), staffName: z.string() }),
      z.object({
        kind: z.literal('hire'),
        name: z.string(),
        departmentName: z.string(),
        newDepartment: z.boolean(),
      }),
      z.object({
        kind: z.literal('queue'),
        staffId: z.string().optional(),
        staffName: z.string().optional(),
      }),
    ]),
    ofType: z.number(),
    ofTypeWorking: z.number(),
    peopleWorking: z.number(),
    limit: z.number(),
  });

  /** A notice is read in full, since its toast reads its fields; the other events are trusted as the server sent them. */
  readonly serverEvent = z.custom<ServerEvent>(
    (value) =>
      this.isRecord(value) &&
      typeof value.type === 'string' &&
      (value.type === 'notice'
        ? noticeSchema.safeParse(value.notice).success
        : SERVER_EVENT_TYPES.has(value.type)),
  );

  /** The failure the server described, wherever the HTTP client tucked it away. */
  failureViewIn(value: unknown): FailureView | undefined {
    if (!this.isRecord(value) || Object.getPrototypeOf(value) !== Object.prototype)
      return undefined;
    const direct = this.failureView.safeParse(value);
    if (direct.success) return direct.data;
    // A refused command's envelope (`{ ok: false, failure }`) comes in the body of an HTTP failure.
    return this.failureViewIn(value.failure) ?? this.failureViewIn(value.error);
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
  }
}
