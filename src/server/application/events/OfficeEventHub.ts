import type { Failure, Result } from '@jsfsi-core/ts-crossplatform';

import type { Notice } from '#shared/contract/Notices';
import type { OfficeSnapshot } from '#shared/contract/OfficeSnapshot';
import type { ServerEvent } from '#shared/contract/ServerEvent';
import type { TranscriptEntry } from '#shared/kernel/Transcript';

import type { Task } from '../../domain/models/task/Task';
import type { OfficeEvent, OfficeEvents } from '../../domain/ports/OfficeEvents';

export type ServerEventListener = (event: ServerEvent) => void;

export type SnapshotSource = () => Promise<Result<OfficeSnapshot, Failure>>;

const BATCH_MS = 50;

export class OfficeEventHub implements OfficeEvents {
  private readonly listeners = new Set<ServerEventListener>();
  private officeChanged = false;
  private readonly tasks = new Map<string, Task>();
  private readonly transcripts = new Map<string, Map<string, TranscriptEntry>>();
  /** The conversations written anew since the last batch went out. */
  private readonly replaced = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly snapshot: SnapshotSource,
    private readonly batchMs = BATCH_MS,
  ) {}

  subscribe(listener: ServerEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  publish(event: OfficeEvent): void {
    switch (event.type) {
      case 'office.changed':
        this.officeChanged = true;
        break;
      case 'task.changed':
        this.tasks.set(event.task.id, event.task);
        break;
      case 'transcript.changed':
        this.mergeTranscript(event.taskId, event.entries, event.replace);
        break;
      case 'notice':
        // The notice board keeps notices and hands them over through `notice`.
        return;
      case 'terminal.output':
        this.emit({ type: 'terminal', tabId: event.tabId, seq: event.seq, data: event.data });
        return;
      case 'browser.frame':
        this.emit({ type: 'browser', tabId: event.tabId, frame: event.frame });
        return;
    }
    this.timer ??= setTimeout(() => void this.flush(), this.batchMs);
  }

  /** A new notice goes out at once, for its toast. */
  notice(notice: Notice): void {
    this.emit({ type: 'notice', notice });
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const officeChanged = this.officeChanged;
    const tasks = [...this.tasks.values()];
    const transcripts = [...this.transcripts].map(([taskId, entries]) => ({
      taskId,
      entries: [...entries.values()],
      replace: this.replaced.has(taskId),
    }));
    this.officeChanged = false;
    this.tasks.clear();
    this.transcripts.clear();
    this.replaced.clear();
    if (officeChanged) await this.emitSnapshot();
    else if (tasks.length > 0) this.emit({ type: 'tasks', tasks });
    for (const { taskId, entries, replace } of transcripts) {
      this.emit({ type: 'transcript', taskId, entries, ...(replace ? { replace: true as const } : {}) });
    }
  }

  private async emitSnapshot(): Promise<void> {
    const [snapshot] = await this.snapshot();
    if (snapshot) this.emit({ type: 'snapshot', snapshot });
  }

  private mergeTranscript(taskId: string, entries: readonly TranscriptEntry[], replace?: true): void {
    if (replace) this.replaced.add(taskId);
    const merged = (!replace && this.transcripts.get(taskId)) || new Map<string, TranscriptEntry>();
    for (const entry of entries) merged.set(entry.id, entry);
    this.transcripts.set(taskId, merged);
  }

  private emit(event: ServerEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
