// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeTools } from '@cubo/contract/kernel/OfficeTools';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import type { BrowserFailure } from '../../models/BrowserFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TestBrowsers } from '../../ports/TestBrowsers';
import { FrameThrottle } from '../frame-throttle/FrameThrottle';

/** About eight pictures a second: enough to follow a test run. */
export const TEST_FRAME_INTERVAL_MS = 125;

/** Who watches each task's test browser, live and watch only; it streams while at least one pane shows it. */
@Injectable()
export class TaskBrowserWatches {
  private readonly watching = new Map<string, number>();
  private readonly throttle: FrameThrottle;

  constructor(
    private readonly browsers: TestBrowsers,
    events: OfficeEvents,
    private readonly officeTools: OfficeTools,
  ) {
    this.throttle = new FrameThrottle(
      TEST_FRAME_INTERVAL_MS,
      () => this.now(),
      (tabId, frame) => events.publish({ type: 'browser.frame', tabId, frame }),
    );
  }

  async watch(
    taskId: string,
    width: number,
    height: number,
  ): Promise<Result<void, BrowserFailure>> {
    const key = this.officeTools.testBrowserTabId(taskId);
    const [, failure] = await this.browsers.watch(taskId, width, height, (frame) =>
      this.throttle.push(key, frame),
    );
    if (failure) return Fail(failure);
    this.watching.set(taskId, (this.watching.get(taskId) ?? 0) + 1);
    return Ok(undefined);
  }

  async unwatch(taskId: string): Promise<Result<void, BrowserFailure>> {
    const left = (this.watching.get(taskId) ?? 1) - 1;
    if (left > 0) {
      this.watching.set(taskId, left);
      return Ok(undefined);
    }
    this.watching.delete(taskId);
    this.throttle.drop(this.officeTools.testBrowserTabId(taskId));
    await this.browsers.unwatch(taskId);
    return Ok(undefined);
  }

  /** The time pictures are spaced by. */
  protected now(): number {
    return Date.now();
  }
}
