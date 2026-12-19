import type { UsageQuery, UsageReportView } from '@cubo/contract/contract/Usage';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageEntries } from '../../models/UsageEntries';
import type { UsageCompaction, UsageEntry, UsageTurn } from '../../models/UsageEntry';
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
        this.entries.set(this.usageEntries.entryKey(entry.day, entry.subject), entry);
    }
    return Ok(undefined);
  }

  record(turn: Omit<UsageTurn, 'at'>): void {
    const at = this.clock.now();
    const key = this.usageEntries.entryKey(this.usageEntries.localDay(at), turn.subject);
    this.entries.set(key, this.usageEntries.addTurn(this.entries.get(key), { ...turn, at }));
    void this.store.save([...this.entries.values()]);
    this.events.publish({ type: 'office.changed' });
  }

  /** A compaction, on the day it ended, for the subject whose tokens the same day's row counts. */
  recordCompaction(compaction: Omit<UsageCompaction, 'at'>): void {
    const at = this.clock.now();
    const key = this.usageEntries.entryKey(this.usageEntries.localDay(at), compaction.subject);
    this.entries.set(
      key,
      this.usageEntries.addCompaction(this.entries.get(key), { ...compaction, at }),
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
