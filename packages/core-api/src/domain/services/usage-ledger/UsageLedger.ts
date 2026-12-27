import type { UsageQuery, UsageReportView } from '@cubo/contract/contract/Usage';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageEntries } from '../../models/UsageEntries';
import type { UsageCompaction, UsageEntry, UsageRun, UsageTurn } from '../../models/UsageEntry';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type DeliveredTask, UsageReport } from '../../models/UsageReport';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageStore } from '../../ports/UsageStore';

/** How long the ledger keeps a day: a year and a bit, so a year compares with the one before it in part. */
export const KEEP_DAYS = 400;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Today's tokens by person and by floor. */
export type TokensToday = {
  readonly staff: ReadonlyMap<string, number>;
  readonly floors: ReadonlyMap<string, number>;
};

/** Takes the tokens of each turn, and the office's compactions of each subject's context. */
export type TokenRecorder = {
  record(turn: Omit<UsageTurn, 'at'>): void;
  recordCompaction?(compaction: Omit<UsageCompaction, 'at'>): void;
};

/**
 * The token ledger: every turn's tokens, by subject and day, for any period. Tokens are watched, never limited: the ledger
 * points out what takes far more than usual and stops nothing.
 */
@Injectable()
export class UsageLedger implements TokenRecorder {
  private readonly entries = new Map<string, UsageEntry>();
  /** The harness and model each subject's latest turn ran on, for the compactions that come after it. */
  private readonly lastRuns = new Map<string, UsageRun>();

  constructor(
    private readonly store: UsageStore,
    private readonly clock: Clock,
    private readonly events: OfficeEvents,
    private readonly usageEntries: UsageEntries,
    private readonly usageReport: UsageReport,
  ) {}

  /** Reads the ledger, leaving out the days it no longer keeps. */
  async load(): Promise<Result<void, StorageFailure>> {
    const [entries, failure] = await this.store.load();
    if (failure) return Fail(failure);
    const oldest = this.usageEntries.localDay(
      new Date(Date.parse(this.clock.now()) - KEEP_DAYS * DAY_MS).toISOString(),
    );
    for (const entry of entries) {
      if (entry.day >= oldest)
        this.entries.set(
          this.usageEntries.entryKey(entry.day, entry.subject, this.runOfEntry(entry)),
          entry,
        );
    }
    return Ok(undefined);
  }

  private runOfEntry(entry: UsageEntry): UsageRun | undefined {
    return entry.harnessId
      ? {
          harnessId: entry.harnessId,
          ...(entry.modelId ? { modelId: entry.modelId } : {}),
        }
      : undefined;
  }

  private subjectKey(subject: UsageEntry['subject']) {
    return `${subject.kind}|${subject.id}`;
  }

  record(turn: Omit<UsageTurn, 'at'>): void {
    const at = this.clock.now();
    if (turn.run && !turn.aside) this.lastRuns.set(this.subjectKey(turn.subject), turn.run);
    const key = this.usageEntries.entryKey(this.usageEntries.localDay(at), turn.subject, turn.run);
    this.entries.set(key, this.usageEntries.addTurn(this.entries.get(key), { ...turn, at }));
    void this.store.save([...this.entries.values()]);
    this.events.publish({ type: 'office.changed' });
  }

  /** A compaction, on the day it ended, for the subject whose tokens the same day's row counts. */
  recordCompaction(compaction: Omit<UsageCompaction, 'at'>): void {
    const at = this.clock.now();
    const run = this.lastRuns.get(this.subjectKey(compaction.subject));
    const key = this.usageEntries.entryKey(this.usageEntries.localDay(at), compaction.subject, run);
    this.entries.set(
      key,
      this.usageEntries.addCompaction(this.entries.get(key), {
        ...compaction,
        at,
        ...(run ? { run } : {}),
      }),
    );
    void this.store.save([...this.entries.values()]);
    this.events.publish({ type: 'office.changed' });
  }

  /** Forgets the entries of a floor that is gone. */
  dropFloor(floorId: string): void {
    for (const [key, entry] of this.entries) {
      if (entry.floorId === floorId) this.entries.delete(key);
    }
  }

  today(): TokensToday {
    const day = this.usageEntries.localDay(this.clock.now());
    const staff = new Map<string, number>();
    const floors = new Map<string, number>();
    for (const entry of this.entries.values()) {
      if (entry.day !== day) continue;
      const { staffId } = entry.subject;
      if (staffId) staff.set(staffId, (staff.get(staffId) ?? 0) + entry.total);
      floors.set(entry.floorId, (floors.get(entry.floorId) ?? 0) + entry.total);
    }
    return { staff, floors };
  }

  report(query: UsageQuery, tasks: readonly DeliveredTask[]): UsageReportView {
    return this.usageReport.usageReport(
      [...this.entries.values()],
      tasks,
      query,
      this.usageEntries.localDay(this.clock.now()),
    );
  }
}
