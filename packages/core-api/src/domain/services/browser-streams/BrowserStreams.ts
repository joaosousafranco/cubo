// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import type { BrowserInput, FrameWatcher, Unwatch } from '../../models/Browser';
import type { BrowserFailure } from '../../models/BrowserFailure';
import type { BrowserTabNotFoundFailure } from '../../models/BrowserTabNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorBrowsers } from '../floor-browsers/FloorBrowsers';
import { FrameGate } from '../frame-gate/FrameGate';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskBrowserWatches } from '../task-browser-watches/TaskBrowserWatches';

export type StreamFailure = BrowserTabNotFoundFailure | BrowserFailure;

/** What a pane draws: its size in CSS pixels and its pixel density. */
export type StreamSize = {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
};

/** One pane's live view of a tab. */
export type BrowserStreamWatch = {
  /** The pane changed size. */
  resize(size: StreamSize): Promise<Result<void, StreamFailure>>;
  /** The pane showed the last picture it was sent: the next may go. */
  shown(): void;
  /** What the reader did on the picture; a task's test browser is watch only, so it takes none. */
  input(input: BrowserInput): Promise<Result<void, StreamFailure>>;
  close(): Promise<void>;
};

/**
 * Live views of browser tabs, a floor's own or a task's test browser, one per pane. Each pane gets pictures at its
 * own pace (see `FrameGate`) and sends what the reader does on the same connection.
 */
@Injectable()
export class BrowserStreams {
  constructor(
    private readonly floorBrowsers: FloorBrowsers,
    private readonly taskWatches: TaskBrowserWatches,
    private readonly officeTools: OfficeTools,
  ) {}

  async open(
    tabId: string,
    size: StreamSize,
    sink: FrameWatcher,
  ): Promise<Result<BrowserStreamWatch, StreamFailure>> {
    const gate = new FrameGate((frame) => sink.frame(frame));
    const watcher: FrameWatcher = { frame: (frame) => gate.push(frame), ended: () => sink.ended() };
    const [unwatch, failure] = await this.start(tabId, size, watcher);
    if (failure) return Fail(failure);
    return Ok(this.watchOf(tabId, unwatch, gate, watcher));
  }

  private start(
    tabId: string,
    { width, height, scale }: StreamSize,
    watcher: FrameWatcher,
  ): Promise<Result<Unwatch, StreamFailure>> {
    const taskId = this.officeTools.taskOfTestBrowserTabId(tabId);
    return taskId
      ? this.taskWatches.watch(taskId, width, height, scale, (frame) => watcher.frame(frame))
      : // Each start is a watcher of its own: letting go of the old size must not let go of the new one.
        this.floorBrowsers.watch(tabId, width, height, scale, {
          frame: (frame) => watcher.frame(frame),
          ended: () => watcher.ended(),
        });
  }

  private watchOf(
    tabId: string,
    first: Unwatch,
    gate: FrameGate,
    watcher: FrameWatcher,
  ): BrowserStreamWatch {
    let unwatch = first;
    let closed = false;
    return {
      resize: async (size) => {
        if (closed) return Ok(undefined);
        // The new size is asked before the old one is let go of, so the page's pictures never stop.
        const [next, failure] = await this.start(tabId, size, watcher);
        if (failure) return Fail(failure);
        const previous = unwatch;
        unwatch = next;
        if (closed) await next();
        await previous();
        return Ok(undefined);
      },
      shown: () => gate.shown(),
      input: async (input) =>
        this.officeTools.taskOfTestBrowserTabId(tabId)
          ? Ok(undefined)
          : this.floorBrowsers.input(tabId, input),
      close: async () => {
        if (closed) return;
        closed = true;
        gate.close();
        await unwatch();
      },
    };
  }
}
