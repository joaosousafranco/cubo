import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { BrowserFrame } from '../models/Browser';
import type { BrowserFailure } from '../models/BrowserFailure';
import type { TaskPlace } from '../models/TaskPlace';
import type { StdioToolServer } from './ToolAccess';

/** A task's own test browser: the MCP server its agent drives it with, and what the agent is told about it. */
export type TestBrowser = {
  readonly server: StdioToolServer;
  readonly guide: string;
  /** Where the browser's DevTools listen, for the floor's browser to show its pages. */
  readonly endpoint: string;
};

/** How a test run ended, and the end of what it printed. */
export type TestRunReport = { readonly exitCode: number; readonly output: string };

/** Headless browsers of each task's own, for its agent to test in; each goes when its task is done. */
export abstract class TestBrowsers {
  abstract open(place: TaskPlace): Promise<Result<TestBrowser, BrowserFailure>>;
  abstract close(taskId: string): Promise<void>;
  /** Sends pictures of the task's browser's newest page, about the size given (CSS pixels, drawn at `scale`), until unwatched. */
  abstract watch(
    taskId: string,
    width: number,
    height: number,
    scale: number,
    onFrame: (frame: BrowserFrame) => void,
  ): Promise<Result<void, BrowserFailure>>;
  abstract unwatch(taskId: string): Promise<void>;
  /**
   * Runs the project's own Playwright tests in the task's folder, in a browser the task's watchers see while it runs
   * (then they see the task's own browser again).
   */
  abstract runTests(
    taskId: string,
    cwd: string,
    args: readonly string[],
    onBrowser?: (endpoint: string) => void,
  ): Promise<Result<TestRunReport, BrowserFailure>>;
  /** Closes them all, and clears what an office that stopped abruptly left behind. */
  abstract closeAll(): Promise<void>;
}
