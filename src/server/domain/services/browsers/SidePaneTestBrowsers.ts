import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { BrowserFrame, BrowserSource } from '../../models/browser/Browser';
import type { BrowserFailure } from '../../models/browser/failures/BrowserFailure';
import type { TestBrowser, TestBrowsers, TestRunReport } from '../../ports/TestBrowsers';
import type { FloorBrowsers } from './FloorBrowsers';

/** Where a task's agent sits: its floor and its person's name. */
export type AgentSeat = { readonly floorId: string; readonly name: string };

/** The key the floor's browser follows a task's test browser by, and a run of its tests. */
export const testBrowserKey = (taskId: string) => `test-browser:${taskId}`;
export const testRunKey = (taskId: string) => `test-run:${taskId}`;

/**
 * Each task's test browser, and each run of its project's tests, shown in the side pane as tabs of its floor's browser,
 * tagged with the agent: the user sees every page an agent drives with Playwright where they see the floor's own.
 */
export class SidePaneTestBrowsers implements TestBrowsers {
  constructor(
    private readonly browsers: TestBrowsers,
    private readonly sidePane: Pick<FloorBrowsers, 'follow' | 'release'>,
    private readonly seatOf: (taskId: string) => Promise<AgentSeat | undefined>,
  ) {}

  async open(taskId: string): Promise<Result<TestBrowser, BrowserFailure>> {
    const [browser, failure] = await this.browsers.open(taskId);
    if (failure) return Fail(failure);
    await this.show(taskId, testBrowserKey(taskId), browser.endpoint, 'testBrowser');
    return Ok(browser);
  }

  async close(taskId: string): Promise<void> {
    await this.sidePane.release(testBrowserKey(taskId));
    await this.browsers.close(taskId);
  }

  watch(
    taskId: string,
    width: number,
    height: number,
    onFrame: (frame: BrowserFrame) => void,
  ): Promise<Result<void, BrowserFailure>> {
    return this.browsers.watch(taskId, width, height, onFrame);
  }

  unwatch(taskId: string): Promise<void> {
    return this.browsers.unwatch(taskId);
  }

  async runTests(
    taskId: string,
    cwd: string,
    args: readonly string[],
    onBrowser?: (endpoint: string) => void,
  ): Promise<Result<TestRunReport, BrowserFailure>> {
    const report = await this.browsers.runTests(taskId, cwd, args, (endpoint) => {
      onBrowser?.(endpoint);
      void this.show(taskId, testRunKey(taskId), endpoint, 'testRun');
    });
    await this.sidePane.release(testRunKey(taskId));
    return report;
  }

  closeAll(): Promise<void> {
    return this.browsers.closeAll();
  }

  /** The browser's pages as the floor's tabs; a browser the side pane cannot reach is only not shown there. */
  private async show(taskId: string, key: string, endpoint: string, from: BrowserSource): Promise<void> {
    const seat = await this.seatOf(taskId);
    if (!seat) return;
    await this.sidePane.follow(seat.floorId, key, endpoint, { kind: 'agent', taskId, name: seat.name }, from);
  }
}
