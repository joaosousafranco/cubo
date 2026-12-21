import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import type { BrowserFrame, BrowserSource } from '../../models/Browser';
import type { BrowserFailure } from '../../models/BrowserFailure';
import type { TaskPlace } from '../../models/TaskPlace';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type TestBrowser, TestBrowsers, type TestRunReport } from '../../ports/TestBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorBrowsers } from '../floor-browsers/FloorBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskTerminalAccess } from '../task-terminal-access/TaskTerminalAccess';

/**
 * Each task's test browser, and each run of its project's tests, shown in the side pane as tabs of its floor's browser,
 * tagged with the agent: the user sees every page an agent drives with Playwright where they see the floor's own.
 */
@Injectable()
export class SidePaneTestBrowsers implements TestBrowsers {
  constructor(
    private readonly browsers: TestBrowsers,
    private readonly sidePane: FloorBrowsers,
    private readonly seats: TaskTerminalAccess,
  ) {}

  async open(place: TaskPlace): Promise<Result<TestBrowser, BrowserFailure>> {
    const { taskId } = place;
    const [browser, failure] = await this.browsers.open(place);
    if (failure) return Fail(failure);
    await this.show(taskId, this.testBrowserKey(taskId), browser.endpoint, 'testBrowser');
    return Ok(browser);
  }

  async close(taskId: string): Promise<void> {
    await this.sidePane.release(this.testBrowserKey(taskId));
    await this.browsers.close(taskId);
  }

  watch(
    taskId: string,
    width: number,
    height: number,
    scale: number,
    onFrame: (frame: BrowserFrame) => void,
  ): Promise<Result<void, BrowserFailure>> {
    return this.browsers.watch(taskId, width, height, scale, onFrame);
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
      void this.show(taskId, this.testRunKey(taskId), endpoint, 'testRun');
    });
    await this.sidePane.release(this.testRunKey(taskId));
    return report;
  }

  closeAll(): Promise<void> {
    return this.browsers.closeAll();
  }

  /** The browser's pages as the floor's tabs; a browser the side pane cannot reach is only not shown there. */
  private async show(
    taskId: string,
    key: string,
    endpoint: string,
    from: BrowserSource,
  ): Promise<void> {
    const seat = await this.seats.seat(taskId);
    if (!seat) return;
    await this.sidePane.follow(
      seat.floorId,
      key,
      endpoint,
      { kind: 'agent', taskId, name: seat.name },
      from,
    );
  }

  /** The key the floor's browser follows a task's test browser by. */
  private testBrowserKey(taskId: string): string {
    return `test-browser:${taskId}`;
  }

  /** The key the floor's browser follows a run of a task's tests by. */
  private testRunKey(taskId: string): string {
    return `test-run:${taskId}`;
  }
}
