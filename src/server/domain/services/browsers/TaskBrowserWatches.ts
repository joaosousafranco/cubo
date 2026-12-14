import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { testBrowserTabId } from '#shared/kernel/OfficeTools';

import type { BrowserFailure } from '../../models/browser/failures/BrowserFailure';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { TestBrowsers } from '../../ports/TestBrowsers';
import { FrameThrottle } from './FrameThrottle';

/** About eight pictures a second: enough to follow a test run. */
export const TEST_FRAME_INTERVAL_MS = 125;

/** Who watches each task's test browser, live and watch only; it streams while at least one pane shows it. */
export class TaskBrowserWatches {
  private readonly watching = new Map<string, number>();
  private readonly throttle: FrameThrottle;

  constructor(
    private readonly browsers: Pick<TestBrowsers, 'watch' | 'unwatch'>,
    events: OfficeEvents,
    intervalMs = TEST_FRAME_INTERVAL_MS,
    now: () => number = Date.now,
  ) {
    this.throttle = new FrameThrottle(intervalMs, now, (tabId, frame) =>
      events.publish({ type: 'browser.frame', tabId, frame }),
    );
  }

  async watch(taskId: string, width: number, height: number): Promise<Result<void, BrowserFailure>> {
    const key = testBrowserTabId(taskId);
    const [, failure] = await this.browsers.watch(taskId, width, height, (frame) => this.throttle.push(key, frame));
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
    this.throttle.drop(testBrowserTabId(taskId));
    await this.browsers.unwatch(taskId);
    return Ok(undefined);
  }
}
