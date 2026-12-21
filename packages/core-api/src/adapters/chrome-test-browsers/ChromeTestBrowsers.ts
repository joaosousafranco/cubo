import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { CustomLogger } from '@jsfsi-core/ts-nestjs';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type { BrowserFrame } from '../../domain/models/Browser';
import { BrowserFailure } from '../../domain/models/BrowserFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StoredIds } from '../../domain/models/StoredIds';
import type { TaskPlace } from '../../domain/models/TaskPlace';
import type { TestBrowser, TestBrowsers, TestRunReport } from '../../domain/ports/TestBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { CdpFields } from '../cdp-fields/CdpFields';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { CdpSockets } from '../cdp-sockets/CdpSockets';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ChromeLocations } from '../chrome-locations/ChromeLocations';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type ChromeLaunch, ChromeProcess } from '../chrome-process/ChromeProcess';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NodeRuntime } from '../node-runtime/NodeRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { QuietRemover } from '../quiet-remover/QuietRemover';
import { PageScreen } from './PageScreen';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PlaywrightRun } from './PlaywrightRun';

/** Where a task's test browser keeps its profile and output, in its task folder. */
const TEST_BROWSER_FOLDER = 'test-browser';

/** How often a watcher looks for a test run's browser until it opens. */
export const RUN_POLL_MS = 250;

type Viewer = {
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly onFrame: (frame: BrowserFrame) => void;
};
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

/**
 * A headless Chrome per task, each with a profile of its own under `root`, driven by the agent through Playwright's MCP
 * server attached over the DevTools protocol.
 */
@Injectable()
export class ChromeTestBrowsers implements TestBrowsers {
  protected readonly pollMs: number = RUN_POLL_MS;
  private readonly profiles = new Map<string, string>();
  private readonly running = new Map<string, ChromeLaunch>();
  private readonly screens = new Map<string, PageScreen>();
  private readonly viewers = new Map<string, Viewer>();
  private readonly runs = new Map<string, Run>();
  private readonly logger = new CustomLogger(ChromeTestBrowsers.name);

  constructor(
    private readonly folder: OfficeDataFolder,
    private readonly locations: ChromeLocations,
    private readonly chrome: ChromeProcess,
    private readonly remover: QuietRemover,
    private readonly node: NodeRuntime,
    private readonly sockets: CdpSockets,
    private readonly playwright: PlaywrightRun,
    private readonly fields: CdpFields,
    private readonly ids: StoredIds,
    private readonly errors: FileSystemErrors,
  ) {}

  /** Where Playwright's MCP server is: installed with the office, pinned. */
  cli(): string {
    return join(dirname(this.resolvePackage('@playwright/mcp/package.json')), 'cli.js');
  }

  async open(place: TaskPlace): Promise<Result<TestBrowser, BrowserFailure>> {
    const { taskId } = place;
    if (!this.ids.isSafePlace(place))
      return Fail(new BrowserFailure(`Invalid task place: ${place.floorId}/${taskId}`));
    await this.close(taskId);
    const chrome = this.locations.find();
    if (!chrome)
      return Fail(
        new BrowserFailure('Chrome, Chromium or Edge is not installed on this computer.'),
      );
    const profile = this.folder.floorPath(place.floorId, 'tasks', taskId, TEST_BROWSER_FOLDER);
    const [launched, failure] = await this.chrome.launch(chrome, join(profile, 'profile'));
    if (failure) return Fail(failure);
    this.running.set(taskId, launched);
    this.profiles.set(taskId, profile);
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
    scale: number,
    onFrame: (frame: BrowserFrame) => void,
  ): Promise<Result<void, BrowserFailure>> {
    await this.unwatch(taskId);
    if (!this.running.has(taskId) && !this.runs.has(taskId)) {
      return Fail(new BrowserFailure('This task has no test browser now.'));
    }
    this.viewers.set(taskId, { width, height, scale, onFrame });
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
    const port = await this.playwright.freePort();
    const run: Run = {};
    this.runs.set(taskId, run);
    const finished = this.playwright.run({ cwd, args, port });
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
      const endpoint = run.endpoint ? undefined : await this.playwright.browserAt(port);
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
      return this.runs.has(taskId)
        ? Ok(undefined)
        : Fail(new BrowserFailure('This task has no test browser now.'));
    const [cdp, failure] = await this.sockets.connect(endpoint);
    if (failure) return Fail(failure);
    const source = run ? 'testRun' : 'browser';
    const screen = new PageScreen(
      cdp,
      this.fields,
      viewer.width,
      viewer.height,
      viewer.scale,
      (frame) => viewer.onFrame({ ...frame, source }),
    );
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
    const profile = this.profiles.get(taskId);
    this.profiles.delete(taskId);
    if (profile) await this.remover.remove(profile);
  }

  async closeAll(): Promise<void> {
    const tasks = [...this.running.keys()];
    for (const taskId of tasks) await this.close(taskId);
    for (const floor of await this.folders(this.folder.path('floors')))
      for (const task of await this.folders(this.folder.floorPath(floor, 'tasks')))
        await this.remover.remove(this.folder.floorPath(floor, 'tasks', task, TEST_BROWSER_FOLDER));
  }

  /** The names of the folders in a folder: none when it is not there, or cannot be read (which is told). */
  private async folders(path: string): Promise<string[]> {
    try {
      const entries = await readdir(path, { withFileTypes: true });
      return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    } catch (error) {
      if (this.errors.codeOf(error) !== 'ENOENT') {
        this.logger.warn(
          `Could not look for test browsers in ${path}: ${this.errors.messageOf(error)}`,
        );
      }
      return [];
    }
  }

  protected resolvePackage(request: string): string {
    return require.resolve(request);
  }
}
