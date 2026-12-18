import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { forwardRef, Inject, Injectable } from '@nestjs/common';

import type { Task } from '../../../domain/models/Task';
import type { OfficeEvent, OfficeEvents } from '../../../domain/ports/OfficeEvents';
import { NoticeBoard } from '../../../domain/services/notice-board/NoticeBoard';
import { OfficeQueries } from '../../../domain/services/office-queries/OfficeQueries';

export type ServerEventListener = (event: ServerEvent) => void;

/** How long changes gather before they go out together. */
const BATCH_MS = 50;

/**
 * The office's events, as the clients of the event stream get them. Notices go out at once, for their toasts; terminal
 * output and browser pictures too, already batched where they come from; task, transcript and office changes gather for
 * {@link BATCH_MS} and go out as the latest of each (a fresh snapshot when the office changed). Bound as `OfficeEvents`.
 * The notice board and the snapshot both reach back to services that publish here, hence the forward references.
 */
@Injectable()
export class OfficeEventHub implements OfficeEvents {
  private readonly listeners = new Set<ServerEventListener>();
  private officeChanged = false;
  private readonly tasks = new Map<string, Task>();
  private readonly transcripts = new Map<string, Map<string, TranscriptEntry>>();
  /** The conversations written anew since the last batch went out. */
  private readonly replaced = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    @Inject(forwardRef(() => OfficeQueries)) private readonly queries: OfficeQueries,
    @Inject(forwardRef(() => NoticeBoard)) private readonly board: NoticeBoard,
  ) {}

  subscribe(listener: ServerEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  publish(event: OfficeEvent): void {
    for (const notice of this.board.heard(event)) this.emit({ type: 'notice', notice });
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
        // The notice board kept it, and it went out above.
        return;
      case 'terminal.output':
        this.emit({ type: 'terminal', tabId: event.tabId, seq: event.seq, data: event.data });
        return;
      case 'browser.frame':
        this.emit({ type: 'browser', tabId: event.tabId, frame: event.frame });
        return;
    }
    this.timer ??= setTimeout(() => void this.flush(), BATCH_MS);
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
      this.emit({
        type: 'transcript',
        taskId,
        entries,
        ...(replace ? { replace: true as const } : {}),
      });
    }
  }

  private async emitSnapshot(): Promise<void> {
    const [snapshot] = await this.queries.snapshot();
    if (snapshot) this.emit({ type: 'snapshot', snapshot });
  }

  private mergeTranscript(
    taskId: string,
    entries: readonly TranscriptEntry[],
    replace?: true,
  ): void {
    if (replace) this.replaced.add(taskId);
    const merged = (!replace && this.transcripts.get(taskId)) || new Map<string, TranscriptEntry>();
    for (const entry of entries) merged.set(entry.id, entry);
    this.transcripts.set(taskId, merged);
  }

  private emit(event: ServerEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
