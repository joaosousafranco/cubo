import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { BrowserFrame } from '../src/domain/models/Browser';
import { BrowserFailure } from '../src/domain/models/BrowserFailure';
import type { TaskPlace } from '../src/domain/models/TaskPlace';
import type { TestBrowser, TestBrowsers, TestRunReport } from '../src/domain/ports/TestBrowsers';

/** Test browsers that only remember who asked for them. */
export class FakeTestBrowsers implements TestBrowsers {
  readonly opened: TaskPlace[] = [];
  readonly closed: string[] = [];
  closedAll = 0;
  failing: string | undefined;

  async open(place: TaskPlace): Promise<Result<TestBrowser, BrowserFailure>> {
    const { taskId } = place;
    this.opened.push(place);
    if (this.failing) return Fail(new BrowserFailure(this.failing));
    return Ok({
      server: {
        name: 'browser',
        command: 'node',
        args: ['cli.js', '--cdp-endpoint', `ws://${taskId}`],
      },
      guide: '## Your test browser',
      endpoint: `ws://${taskId}`,
    });
  }

  async close(taskId: string): Promise<void> {
    this.closed.push(taskId);
  }

  readonly watching = new Map<string, (frame: BrowserFrame) => void>();
  watchFailing: string | undefined;
  readonly scales: number[] = [];

  async watch(
    taskId: string,
    _width: number,
    _height: number,
    scale: number,
    onFrame: (frame: BrowserFrame) => void,
  ) {
    if (this.watchFailing) return Fail(new BrowserFailure(this.watchFailing));
    this.watching.set(taskId, onFrame);
    this.scales.push(scale);
    return Ok(undefined);
  }

  async unwatch(taskId: string): Promise<void> {
    this.watching.delete(taskId);
  }

  readonly runs: { taskId: string; cwd: string; args: readonly string[] }[] = [];
  runResult: Result<TestRunReport, BrowserFailure> = Ok({ exitCode: 0, output: '3 passed (2.1s)' });

  /** Where each run's browser listens, told to whoever asked to hear of it. */
  runBrowser: string | undefined;

  async runTests(
    taskId: string,
    cwd: string,
    args: readonly string[],
    onBrowser?: (endpoint: string) => void,
  ) {
    this.runs.push({ taskId, cwd, args });
    if (this.runBrowser) onBrowser?.(this.runBrowser);
    return this.runResult;
  }

  async closeAll(): Promise<void> {
    this.closedAll += 1;
  }
}
