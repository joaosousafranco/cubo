import type { AgentActivity } from '@cubo/contract/kernel/AgentActivity';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  Transcript,
  type TranscriptChange,
  type TranscriptEntry,
} from '@cubo/contract/kernel/Transcript';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { IdKind } from '../../models/IdKind';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TranscriptStore } from '../../ports/TranscriptStore';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export type NewEntry = DistributiveOmit<TranscriptEntry, 'id' | 'at'>;

/** What an agent does that goes into a conversation: what it says, the tools it uses, and the office's notes. */
export type SpokenActivity = Extract<
  AgentActivity,
  { readonly type: 'message' | 'tool' | 'notice' | 'compaction' }
>;

/**
 * Conversations as they are written: kept in memory once read, saved after each change, and told to the office as they
 * change, each under its floor and its own id. A task's are written with entry ids; a floor chat's and a workshop's have books of their own
 * ({@link ChatTranscriptBook}, {@link WorkshopTranscriptBook}) whose entries are numbered apart.
 */
@Injectable()
export class TranscriptBook {
  /** What the ids of this book's entries are numbered as. */
  protected readonly kind: IdKind = 'entry';
  private readonly transcripts = new Map<string, readonly TranscriptEntry[]>();
  private readonly writes = new Set<Promise<unknown>>();

  constructor(
    private readonly store: TranscriptStore,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly transcript: Transcript,
  ) {}

  async read(
    floorId: string,
    id: string,
  ): Promise<Result<readonly TranscriptEntry[], StorageFailure>> {
    const cached = this.transcripts.get(id);
    if (cached) {
      return Ok(cached);
    }
    const [entries, failure] = await this.store.load(floorId, id);
    if (failure) {
      return Fail(failure);
    }
    const current = this.transcripts.get(id) ?? entries;
    this.transcripts.set(id, current);
    return Ok(current);
  }

  record(floorId: string, id: string, activity: SpokenActivity): void {
    const context = { now: this.clock.now(), newId: () => this.ids.newId(this.kind) };
    const entries = this.transcripts.get(id) ?? [];
    switch (activity.type) {
      case 'message':
        this.apply(floorId, id, this.transcript.applyMessage(entries, activity, context));
        break;
      case 'tool':
        this.apply(floorId, id, this.transcript.applyTool(entries, activity, context));
        break;
      case 'notice':
        this.add(floorId, id, { kind: 'notice', severity: activity.severity, text: activity.text });
        break;
      case 'compaction': {
        const { at: _at, ...record } = activity.record;
        this.add(floorId, id, { kind: 'compaction', ...record });
        break;
      }
    }
  }

  /** Adds an entry and gives back its id. */
  add(floorId: string, id: string, entry: NewEntry): string {
    const entries = this.transcripts.get(id) ?? [];
    const added = this.stamped(entry, this.ids.newId(this.kind), this.clock.now());
    this.apply(floorId, id, this.transcript.appendEntry(entries, added));
    return added.id;
  }

  /** Writes the conversation anew, as a rewind left it; whoever follows it gets it whole. */
  replace(floorId: string, id: string, entries: readonly TranscriptEntry[]): void {
    this.transcripts.set(id, entries);
    this.track(this.store.save(floorId, id, entries));
    this.events.publish({ type: 'transcript.changed', taskId: id, entries, replace: true });
  }

  remove(floorId: string, id: string): void {
    this.transcripts.delete(id);
    this.track(this.store.remove(floorId, id));
  }

  async flush(): Promise<void> {
    await Promise.all([...this.writes]);
  }

  private apply(floorId: string, id: string, change: TranscriptChange): void {
    this.transcripts.set(id, change.entries);
    this.track(this.store.save(floorId, id, change.entries));
    this.events.publish({ type: 'transcript.changed', taskId: id, entries: change.changed });
  }

  private track(write: Promise<unknown>): void {
    this.writes.add(write);
    void write.finally(() => this.writes.delete(write));
  }

  /** A new entry with its id and the moment it was written. */
  private stamped<E extends NewEntry>(
    entry: E,
    id: string,
    at: string,
  ): E & { readonly id: string; readonly at: string } {
    return { ...entry, id, at };
  }
}
