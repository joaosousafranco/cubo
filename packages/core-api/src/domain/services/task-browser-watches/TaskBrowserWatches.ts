import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import type { BrowserFrame, Unwatch } from '../../models/Browser';
import type { BrowserFailure } from '../../models/BrowserFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TestBrowsers } from '../../ports/TestBrowsers';

/**
 * Who watches each task's test browser, live and watch only; it streams while at least one pane shows it, to every pane
 * at the newest size asked.
 */
@Injectable()
export class TaskBrowserWatches {
  private readonly watchers = new Map<string, Set<(frame: BrowserFrame) => void>>();

  constructor(private readonly browsers: TestBrowsers) {}

  async watch(
    taskId: string,
    width: number,
    height: number,
    scale: number,
    onFrame: (frame: BrowserFrame) => void,
  ): Promise<Result<Unwatch, BrowserFailure>> {
    const watchers = this.watchers.get(taskId) ?? new Set();
    this.watchers.set(taskId, watchers);
    watchers.add(onFrame);
    const [, failure] = await this.browsers.watch(taskId, width, height, scale, (frame) => {
      for (const each of [...watchers]) each(frame);
    });
    if (failure) {
      await this.unwatched(taskId, onFrame);
      return Fail(failure);
    }
    return Ok(() => this.unwatched(taskId, onFrame));
  }

  private async unwatched(taskId: string, onFrame: (frame: BrowserFrame) => void): Promise<void> {
    const watchers = this.watchers.get(taskId);
    if (!watchers?.delete(onFrame) || watchers.size > 0) return;
    this.watchers.delete(taskId);
    await this.browsers.unwatch(taskId);
  }
}
