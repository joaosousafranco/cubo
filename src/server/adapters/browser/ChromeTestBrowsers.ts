import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import type { BrowserFrame } from '../../domain/models/browser/Browser';
import { BrowserFailure } from '../../domain/models/browser/failures/BrowserFailure';
import type { TestBrowser, TestBrowsers, TestRunReport } from '../../domain/ports/TestBrowsers';
import { type NodeRuntime, nodeRuntime } from '../system/NodeRuntime';
import { removeQuietly } from '../system/RemoveQuietly';
import { type CdpConnection, connectTo } from './CdpConnection';
import { findChrome } from './ChromeLocations';
import { type ChromeLaunch, launchChrome } from './ChromeProcess';
import { PageScreen } from './PageScreen';
import { browserAt, freePort, type PlaywrightRun, runPlaywright } from './PlaywrightRun';

/** How often a watcher looks for a test run's browser until it opens. */
export const RUN_POLL_MS = 250;

type Viewer = { readonly width: number; readonly height: number; readonly onFrame: (frame: BrowserFrame) => void };
/** A test run: the address of its browser while it is open, and whether the watchers have seen it. */
type Run = { endpoint?: string; seen?: boolean };

/** The size of a test browser's page, as a laptop's. */
export const TEST_VIEWPORT = '1280x800';

/** What a task's agent is told about its test browser. */
export const TEST_BROWSER_GUIDE = [
  '## Your test browser',
  'You have a headless browser of your own for this task, through the `browser` MCP tools (Playwright): open the app ' +
    'you are working on, click through it, fill its forms, read the page and take screenshots, to check that a ' +
    'change works as a user would see it. The user watches it live in the side pane, as tabs of the floor browser ' +
    'tagged with your name. It is yours alone: nobody else drives it, and it goes when the task is done. For a page the ' +
    'user must sign in to, use the floor browser instead. To run the project’s own Playwright end-to-end tests where ' +
    'the user can watch them, also in the side pane, use `browser_run_tests`.',
].join('\n');

/** Where Playwright's MCP server is: installed with the office, pinned. */
export function playwrightMcpCli(
  resolve: (request: string) => string = createRequire(import.meta.url).resolve,
): string {
  return join(dirname(resolve('@playwright/mcp/package.json')), 'cli.js');
}

export type ChromeTestBrowsersOptions = {
  readonly chromePath?: () => string | undefined;
  readonly launch?: (path: string, profileDir: string) => Promise<Result<ChromeLaunch, BrowserFailure>>;
  readonly remove?: (path: string) => Promise<void>;
  readonly cli?: () => string;
  readonly node?: NodeRuntime;
  readonly connect?: (endpoint: string) => Promise<Result<CdpConnection, BrowserFailure>>;
  readonly runTests?: (run: PlaywrightRun) => Promise<Result<TestRunReport, BrowserFailure>>;
  readonly freePort?: () => Promise<number>;
  readonly browserAt?: (port: number) => Promise<string | undefined>;
  readonly pollMs?: number;
};

/**
 * A headless Chrome per task, each with a profile of its own under `root`, driven by the agent through Playwright's MCP
 * server attached over the DevTools protocol.
 */
export class ChromeTestBrowsers implements TestBrowsers {
  private readonly running = new Map<string, ChromeLaunch>();
  private readonly screens = new Map<string, PageScreen>();
  private readonly viewers = new Map<string, Viewer>();
  private readonly runs = new Map<string, Run>();
  private readonly runTestsWith: (run: PlaywrightRun) => Promise<Result<TestRunReport, BrowserFailure>>;
  private readonly freePort: () => Promise<number>;
  private readonly browserAt: (port: number) => Promise<string | undefined>;
  private readonly pollMs: number;
  private readonly connect: (endpoint: string) => Promise<Result<CdpConnection, BrowserFailure>>;
  private readonly chromePath: () => string | undefined;
  private readonly launch: (path: string, profileDir: string) => Promise<Result<ChromeLaunch, BrowserFailure>>;
  private readonly remove: (path: string) => Promise<void>;
  private readonly cli: () => string;
  private readonly node: NodeRuntime;

  constructor(
    private readonly root: string,
    {
      chromePath = () => findChrome(process.platform, process.env, existsSync),
      launch = (path, profileDir) => launchChrome(path, profileDir),
      remove = removeQuietly,
      cli = () => playwrightMcpCli(),
      node = nodeRuntime(),
      connect = connectTo,
      runTests = (run) => runPlaywright(run),
      freePort: port = freePort,
      browserAt: at = browserAt,
      pollMs = RUN_POLL_MS,
    }: ChromeTestBrowsersOptions = {},
  ) {
    this.runTestsWith = runTests;
    this.freePort = port;
    this.browserAt = at;
    this.pollMs = pollMs;
    this.connect = connect;
    this.chromePath = chromePath;
    this.launch = launch;
    this.remove = remove;
    this.cli = cli;
    this.node = node;
  }

  async open(taskId: string): Promise<Result<TestBrowser, BrowserFailure>> {
    await this.close(taskId);
    const chrome = this.chromePath();
    if (!chrome) return Fail(new BrowserFailure('Chrome, Chromium or Edge is not installed on this computer.'));
    const profile = join(this.root, taskId);
    const [launched, failure] = await this.launch(chrome, join(profile, 'profile'));
    if (failure) return Fail(failure);
    this.running.set(taskId, launched);
    void launched.exited.then(() => {
      if (this.running.get(taskId) === launched) this.running.delete(taskId);
    });
    return Ok({
      server: {
        name: 'browser',
        command: this.node.command,
        env: this.node.env,
        args: [
          this.cli(),
          '--cdp-endpoint',
          launched.endpoint,
          '--viewport-size',
          TEST_VIEWPORT,
          '--output-dir',
          join(profile, 'output'),
        ],
      },
      guide: TEST_BROWSER_GUIDE,
      endpoint: launched.endpoint,
    });
  }

  async watch(
    taskId: string,
    width: number,
    height: number,
    onFrame: (frame: BrowserFrame) => void,
  ): Promise<Result<void, BrowserFailure>> {
    await this.unwatch(taskId);
    if (!this.running.has(taskId) && !this.runs.has(taskId)) {
      return Fail(new BrowserFailure('This task has no test browser now.'));
    }
    this.viewers.set(taskId, { width, height, onFrame });
    const [, failure] = await this.show(taskId);
    if (failure) await this.unwatch(taskId);
    return failure ? Fail(failure) : Ok(undefined);
  }

  async unwatch(taskId: string): Promise<void> {
    this.viewers.delete(taskId);
    this.stopScreen(taskId);
  }

  async runTests(
    taskId: string,
    cwd: string,
    args: readonly string[],
    onBrowser?: (endpoint: string) => void,
  ): Promise<Result<TestRunReport, BrowserFailure>> {
    const port = await this.freePort();
    const run: Run = {};
    this.runs.set(taskId, run);
    const finished = this.runTestsWith({ cwd, args, port });
    let done = false;
    void finished.then(() => {
      done = true;
    });
    void this.follow(taskId, run, port, () => done, onBrowser);
    const report = await finished;
    if (this.runs.get(taskId) === run) this.runs.delete(taskId);
    if (run.seen) await this.show(taskId);
    return report;
  }

  /** Looks for the run's browser until it opens, shows it to the watchers, and looks again when it closes. */
  private async follow(
    taskId: string,
    run: Run,
    port: number,
    done: () => boolean,
    onBrowser: ((endpoint: string) => void) | undefined,
  ): Promise<void> {
    while (!done() && this.runs.get(taskId) === run) {
      const endpoint = run.endpoint ? undefined : await this.browserAt(port);
      if (endpoint && !done()) {
        run.endpoint = endpoint;
        run.seen = true;
        onBrowser?.(endpoint);
        const [, failure] = await this.show(taskId, () => {
          run.endpoint = undefined;
        });
        if (failure) run.endpoint = undefined;
      }
      await new Promise((resolve) => setTimeout(resolve, this.pollMs));
    }
  }

  /** Shows the watchers the test run's browser while one runs, else the agent's own. */
  private async show(taskId: string, onClosed?: () => void): Promise<Result<void, BrowserFailure>> {
    const viewer = this.viewers.get(taskId);
    if (!viewer) return Ok(undefined);
    this.stopScreen(taskId);
    const run = this.runs.get(taskId)?.endpoint;
    const endpoint = run ?? this.running.get(taskId)?.endpoint;
    // A run whose browser has not opened yet: the watchers see it once it does.
    if (!endpoint)
      return this.runs.has(taskId) ? Ok(undefined) : Fail(new BrowserFailure('This task has no test browser now.'));
    const [cdp, failure] = await this.connect(endpoint);
    if (failure) return Fail(failure);
    const source = run ? 'testRun' : 'browser';
    const screen = new PageScreen(cdp, viewer.width, viewer.height, (frame) => viewer.onFrame({ ...frame, source }));
    this.screens.set(taskId, screen);
    cdp.onClose(() => {
      if (this.screens.get(taskId) !== screen) return;
      this.screens.delete(taskId);
      onClosed?.();
    });
    const [, startFailure] = await screen.start();
    return startFailure ? Fail(startFailure) : Ok(undefined);
  }

  private stopScreen(taskId: string): void {
    const screen = this.screens.get(taskId);
    this.screens.delete(taskId);
    screen?.stop();
  }

  async close(taskId: string): Promise<void> {
    await this.unwatch(taskId);
    const launched = this.running.get(taskId);
    this.running.delete(taskId);
    if (launched) {
      launched.stop();
      await launched.exited;
    }
    await this.remove(join(this.root, taskId));
  }

  async closeAll(): Promise<void> {
    const tasks = [...this.running.keys()];
    for (const taskId of tasks) await this.close(taskId);
    await this.remove(this.root);
  }
}
