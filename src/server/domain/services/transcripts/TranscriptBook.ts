import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { AgentActivity } from '#shared/kernel/AgentActivity';
import {
  appendEntry,
  applyMessage,
  applyTool,
  type TranscriptChange,
  type TranscriptEntry,
} from '#shared/kernel/Transcript';

import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Clock, IdGenerator } from '../../ports/System';
import type { TranscriptStore } from '../../ports/TranscriptStore';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export type NewEntry = DistributiveOmit<TranscriptEntry, 'id' | 'at'>;

/** What an agent does that goes into a conversation: what it says, the tools it uses, and the office's notes. */
export type SpokenActivity = Extract<AgentActivity, { readonly type: 'message' | 'tool' | 'notice' | 'compaction' }>;

/**
 * Conversations as they are written: kept in memory once read, saved after each change, and told to the office as they
 * change. A task's and a floor chat's conversation are both kept here, each under its own id.
 */
export class TranscriptBook {
  private readonly transcripts = new Map<string, readonly TranscriptEntry[]>();
  private readonly writes = new Set<Promise<unknown>>();

  constructor(
    private readonly store: TranscriptStore,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  async read(id: string): Promise<Result<readonly TranscriptEntry[], StorageFailure>> {
    const cached = this.transcripts.get(id);
    if (cached) {
      return Ok(cached);
    }
    const [entries, failure] = await this.store.load(id);
    if (failure) {
      return Fail(failure);
    }
    const current = this.transcripts.get(id) ?? entries;
    this.transcripts.set(id, current);
    return Ok(current);
  }

  record(id: string, activity: SpokenActivity): void {
    const context = { now: this.clock.now(), newId: () => this.ids.newId() };
    const entries = this.transcripts.get(id) ?? [];
    switch (activity.type) {
      case 'message':
        this.apply(id, applyMessage(entries, activity, context));
        break;
      case 'tool':
        this.apply(id, applyTool(entries, activity, context));
        break;
      case 'notice':
        this.add(id, { kind: 'notice', severity: activity.severity, text: activity.text });
        break;
      case 'compaction': {
        const { at: _at, ...record } = activity.record;
        this.add(id, { kind: 'compaction', ...record });
        break;
      }
    }
  }

  /** Adds an entry and gives back its id. */
  add(id: string, entry: NewEntry): string {
    const entries = this.transcripts.get(id) ?? [];
    const added = stamped(entry, this.ids.newId(), this.clock.now());
    this.apply(id, appendEntry(entries, added));
    return added.id;
  }

  /** Writes the conversation anew, as a rewind left it; whoever follows it gets it whole. */
  replace(id: string, entries: readonly TranscriptEntry[]): void {
    this.transcripts.set(id, entries);
    this.track(this.store.save(id, entries));
    this.events.publish({ type: 'transcript.changed', taskId: id, entries, replace: true });
  }

  remove(id: string): void {
    this.transcripts.delete(id);
    this.track(this.store.remove(id));
  }

  async flush(): Promise<void> {
    await Promise.all([...this.writes]);
  }

  private apply(id: string, change: TranscriptChange): void {
    this.transcripts.set(id, change.entries);
    this.track(this.store.save(id, change.entries));
    this.events.publish({ type: 'transcript.changed', taskId: id, entries: change.changed });
  }

  private track(write: Promise<unknown>): void {
    this.writes.add(write);
    void write.finally(() => this.writes.delete(write));
  }
}

/** A new entry with its id and the moment it was written. */
function stamped<E extends NewEntry>(
  entry: E,
  id: string,
  at: string,
): E & { readonly id: string; readonly at: string } {
  return { ...entry, id, at };
}
