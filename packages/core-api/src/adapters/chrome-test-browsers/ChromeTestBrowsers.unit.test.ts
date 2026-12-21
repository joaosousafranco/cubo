import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Fail, mock, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { CustomLogger } from '@jsfsi-core/ts-nestjs';
import { FakeCdpSocket } from '../../../test/FakeCdpSocket';
import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { BrowserFailure } from '../../domain/models/BrowserFailure';
import { StoredIds } from '../../domain/models/StoredIds';
import type { TestRunReport } from '../../domain/ports/TestBrowsers';
import { CdpConnection } from '../cdp-connection/CdpConnection';
import { CdpFields } from '../cdp-fields/CdpFields';
import { CdpSockets } from '../cdp-sockets/CdpSockets';
import { ChromeLocations } from '../chrome-locations/ChromeLocations';
import { type ChromeLaunch, ChromeProcess } from '../chrome-process/ChromeProcess';
import { ProfileHolders } from '../chrome-process/ProfileHolders';
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
import { NodeProcesses } from '../node-processes/NodeProcesses';
import { NodeRuntime } from '../node-runtime/NodeRuntime';
import { QuietRemover } from '../quiet-remover/QuietRemover';
import { ChromeTestBrowsers, RUN_POLL_MS, TEST_BROWSER_GUIDE } from './ChromeTestBrowsers';
import { PlaywrightRun, type PlaywrightRunRequest } from './PlaywrightRun';

type Collaborators = {
  readonly chromePath?: () => string | undefined;
  readonly launch?: (
    path: string,
    profileDir: string,
  ) => Promise<Result<ChromeLaunch, BrowserFailure>>;
  readonly remove?: (path: string) => Promise<void>;
  readonly cli?: () => string;
  readonly node?: { readonly command: string; readonly env: Readonly<Record<string, string>> };
  readonly connect?: (endpoint: string) => Promise<Result<CdpConnection, BrowserFailure>>;
  readonly runTests?: (run: PlaywrightRunRequest) => Promise<Result<TestRunReport, BrowserFailure>>;
  readonly freePort?: () => Promise<number>;
  readonly browserAt?: (port: number) => Promise<string | undefined>;
  readonly pollMs?: number;
};

/** Test browsers under `root`, over the collaborators a test fakes and this computer's own for the rest. */
function browsersWith(root: string, options: Collaborators = {}): ChromeTestBrowsers {
  const { chromePath, launch, remove, cli, node, connect, runTests, freePort, browserAt, pollMs } =
    options;
  const runtime = node ? mock<NodeRuntime>(node) : new NodeRuntime();
  class ScriptedRun extends PlaywrightRun {
    override run(request: PlaywrightRunRequest): Promise<Result<TestRunReport, BrowserFailure>> {
      return runTests ? runTests(request) : super.run(request);
    }

    override freePort(): Promise<number> {
      return freePort ? freePort() : super.freePort();
    }

    override browserAt(port: number): Promise<string | undefined> {
      return browserAt ? browserAt(port) : super.browserAt(port);
    }
  }
  class ScriptedBrowsers extends ChromeTestBrowsers {
    protected override readonly pollMs = pollMs ?? RUN_POLL_MS;

    override cli(): string {
      return cli ? cli() : super.cli();
    }
  }
  return new ScriptedBrowsers(
    folderAt(root),
    chromePath ? mock<ChromeLocations>({ find: chromePath }) : new ChromeLocations(),
    launch
      ? mock<ChromeProcess>({ launch })
      : new ChromeProcess(new ProfileHolders(new NodeProcesses())),
    remove ? mock<QuietRemover>({ remove }) : new QuietRemover(),
    runtime,
    connect ? mock<CdpSockets>({ connect }) : new CdpSockets(),
    new ScriptedRun(runtime),
    new CdpFields(),
    new StoredIds(),
    new FileSystemErrors(),
  );
}

const ROOT = '/data';
const place = (taskId: string, floorId = 'floor-1') => ({ floorId, taskId });
const taskFolder = (taskId: string, floorId = 'floor-1') =>
  join(ROOT, 'floors', floorId, 'tasks', taskId, 'test-browser');

/** A data folder at `root`, as the office lays it out. */
function folderAt(root: string): OfficeDataFolder {
  return mock<OfficeDataFolder>({
    path: (...segments: string[]) => join(root, ...segments),
    floorPath: (floorId: string, ...segments: string[]) =>
      join(root, 'floors', floorId, ...segments),
  });
}

function fakeChrome(port: number) {
  const ending: { end: () => void } = { end: () => undefined };
  const exited = new Promise<void>((resolve) => {
    ending.end = resolve;
  });
  const launch = {
    endpoint: `ws://127.0.0.1:${port}/devtools/browser/x`,
    exited,
    stopped: 0,
    stop: () => {},
  };
  launch.stop = () => {
    launch.stopped += 1;
    ending.end();
  };
  return { launch, end: () => ending.end() };
}

function setup({ noChrome = false, connectFails = false, failOn = '' } = {}) {
  const sockets: FakeCdpSocket[] = [];
  const launched: { path: string; profile: string }[] = [];
  const chromes: ReturnType<typeof fakeChrome>[] = [];
  const removed: string[] = [];
  const browsers = browsersWith(ROOT, {
    chromePath: () => (noChrome ? undefined : '/usr/bin/chrome'),
    launch: async (path, profile) => {
      launched.push({ path, profile });
      const made = fakeChrome(9000 + chromes.length);
      chromes.push(made);
      return Ok(made.launch);
    },
    remove: async (path) => {
      removed.push(path);
    },
    cli: () => '/office/node_modules/@playwright/mcp/cli.js',
    node: { command: '/usr/bin/node', env: { ELECTRON_RUN_AS_NODE: '1' } },
    connect: async (endpoint) => {
      if (connectFails) return Fail(new BrowserFailure(`Nothing listens at ${endpoint}.`));
      const socket = new FakeCdpSocket((call) =>
        call.method === failOn
          ? { error: 'Target closed' }
          : call.method === 'Target.getTargets'
            ? { targetInfos: [] }
            : {},
      );
      sockets.push(socket);
      return Ok(new CdpConnection(socket));
    },
  });
  return { browsers, launched, chromes, removed, sockets };
}

describe('ChromeTestBrowsers', () => {
  it('opens a task’s test browser in its task folder', async () => {
    // Arrange
    const { browsers, launched } = setup();

    // Act
    const [browser] = await browsers.open(place('task-1'));

    // Assert
    expect({ profile: launched[0]?.profile, args: browser?.server.args.slice(-2) }).toEqual({
      profile: join(taskFolder('task-1'), 'profile'),
      args: ['--output-dir', join(taskFolder('task-1'), 'output')],
    });
  });

  it('starts a Chrome of its own and gives Playwright’s MCP server attached to it', async () => {
    // Arrange
    const { browsers, launched } = setup();

    // Act
    const [browser] = await browsers.open(place('task-1'));

    // Assert
    expect([browser, launched]).toEqual([
      {
        server: {
          name: 'browser',
          command: '/usr/bin/node',
          env: { ELECTRON_RUN_AS_NODE: '1' },
          args: [
            '/office/node_modules/@playwright/mcp/cli.js',
            '--cdp-endpoint',
            'ws://127.0.0.1:9000/devtools/browser/x',
            '--viewport-size',
            '1280x800',
            '--output-dir',
            join(taskFolder('task-1'), 'output'),
          ],
        },
        guide: TEST_BROWSER_GUIDE,
        endpoint: 'ws://127.0.0.1:9000/devtools/browser/x',
      },
      [{ path: '/usr/bin/chrome', profile: join(taskFolder('task-1'), 'profile') }],
    ]);
  });

  it('closes a task’s browser and deletes its profile, and replaces one opened again', async () => {
    // Arrange
    const { browsers, chromes, removed } = setup();
    await browsers.open(place('task-1'));
    await browsers.open(place('task-1'));

    // Act
    await browsers.close('task-1');

    // Assert
    expect([chromes.map((chrome) => chrome.launch.stopped), removed]).toEqual([
      [1, 1],
      [taskFolder('task-1'), taskFolder('task-1')],
    ]);
  });

  it('forgets a browser that ended on its own', async () => {
    // Arrange
    const { browsers, chromes } = setup();
    await browsers.open(place('task-1'));
    chromes[0]?.end();
    await Promise.resolve();
    await Promise.resolve();

    // Act
    await browsers.close('task-1');

    // Assert
    expect(chromes[0]?.launch.stopped).toBe(0);
  });

  it('keeps a browser opened again after the one it replaced ended', async () => {
    // Arrange
    const { browsers, chromes } = setup();
    await browsers.open(place('task-1'));
    await browsers.open(place('task-1'));
    await Promise.resolve();

    // Act
    await browsers.close('task-1');

    // Assert
    expect(chromes[1]?.launch.stopped).toBe(1);
  });

  it('closes them all', async () => {
    // Arrange
    const { browsers, chromes, removed } = setup();
    await browsers.open(place('task-1'));
    await browsers.open(place('task-2', 'floor-2'));

    // Act
    await browsers.closeAll();

    // Assert
    expect([chromes.map((chrome) => chrome.launch.stopped), removed.slice(-2)]).toEqual([
      [1, 1],
      [taskFolder('task-1'), taskFolder('task-2', 'floor-2')],
    ]);
  });

  it('closeAll clears the test browsers of every floor', async () => {
    // Arrange
    const data = mkdtempSync(join(tmpdir(), 'xpo-test-browsers-'));
    const tasks = ['floor-1/tasks/task-1', 'floor-1/tasks/task-2', 'floor-2/tasks/task-3'];
    for (const dir of tasks)
      mkdirSync(join(data, 'floors', dir, 'test-browser', 'profile'), { recursive: true });
    writeFileSync(join(data, 'floors', 'stray.txt'), '');
    const browsers = browsersWith(data);

    // Act
    await browsers.closeAll();

    // Assert
    expect(tasks.map((dir) => existsSync(join(data, 'floors', dir, 'test-browser')))).toEqual([
      false,
      false,
      false,
    ]);
    rmSync(data, { recursive: true, force: true });
  });

  it('closeAll leaves everything else of the tasks and floors', async () => {
    // Arrange
    const data = mkdtempSync(join(tmpdir(), 'xpo-test-browsers-'));
    const kept = [
      join(data, 'floors', 'floor-1', 'tasks', 'task-1', 'transcript.json'),
      join(data, 'floors', 'floor-2', 'tasks', 'task-3', 'attachments.json'),
      join(data, 'floors', 'floor-2', 'browser', 'Default'),
    ];
    for (const dir of ['floor-1/tasks/task-1', 'floor-2/tasks/task-3'])
      mkdirSync(join(data, 'floors', dir, 'test-browser', 'profile'), { recursive: true });
    mkdirSync(join(data, 'floors', 'floor-2', 'browser'), { recursive: true });
    for (const file of kept) writeFileSync(file, '{}');
    const browsers = browsersWith(data);

    // Act
    await browsers.closeAll();

    // Assert
    expect(kept.map((file) => existsSync(file))).toEqual([true, true, true]);
    rmSync(data, { recursive: true, force: true });
  });

  it('closeAll is fine when the office has no floors yet', async () => {
    // Arrange
    const data = mkdtempSync(join(tmpdir(), 'xpo-test-browsers-'));
    const browsers = browsersWith(data);

    const warn = vi.spyOn(CustomLogger.prototype, 'warn');

    // Act
    const closing = browsers.closeAll();

    // Assert
    await expect(closing).resolves.toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
    rmSync(data, { recursive: true, force: true });
  });

  it('closeAll warns of a floors folder it cannot read, and goes on', async () => {
    // Arrange
    const data = mkdtempSync(join(tmpdir(), 'xpo-test-browsers-'));
    writeFileSync(join(data, 'floors'), 'not a folder');
    const warn = vi.spyOn(CustomLogger.prototype, 'warn').mockImplementation(() => undefined);
    const browsers = browsersWith(data);

    // Act
    const closing = browsers.closeAll();

    // Assert
    await expect(closing).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(join(data, 'floors')));
    warn.mockRestore();
    rmSync(data, { recursive: true, force: true });
  });

  it('refuses a place that is not a safe name, launching nothing', async () => {
    // Arrange
    const { browsers, launched } = setup();

    // Act
    const failures = [
      (await browsers.open(place('../x')))[1],
      (await browsers.open(place('task-1', '..')))[1],
    ];

    // Assert
    expect([failures.map((failure) => failure?.message), launched]).toEqual([
      ['Invalid task place: floor-1/../x', 'Invalid task place: ../task-1'],
      [],
    ]);
  });

  it('says when there is no Chrome, or it would not start', async () => {
    // Arrange
    const missing = setup({ noChrome: true });
    const failing = browsersWith(ROOT, {
      chromePath: () => '/usr/bin/chrome',
      launch: async () => Fail(new BrowserFailure('Chrome did not start.')),
      remove: async () => undefined,
    });

    // Act
    const failures = [
      (await missing.browsers.open(place('task-1')))[1],
      (await failing.open(place('task-1')))[1],
    ];

    // Assert
    expect(failures.map((failure) => failure?.message)).toEqual([
      'Chrome, Chromium or Edge is not installed on this computer.',
      'Chrome did not start.',
    ]);
  });

  it('starts with this computer’s Chrome and the installed server by default', async () => {
    // Arrange
    const browsers = browsersWith(join('/nonexistent', 'xpo'), {
      chromePath: () => undefined,
    });

    // Act
    const [, failure] = await browsers.open(place('task-1'));
    await browsers.closeAll();

    // Assert
    expect(failure?.message).toBe('Chrome, Chromium or Edge is not installed on this computer.');
  });
});

describe('ChromeTestBrowsers watching', () => {
  it('connects to the task’s browser to send its pictures, and lets go when unwatched or closed', async () => {
    // Arrange
    const { browsers, sockets } = setup();
    await browsers.open(place('task-1'));
    const frames: string[] = [];

    // Act
    const [, failure] = await browsers.watch('task-1', 640, 480, 1, (frame) =>
      frames.push(frame.data),
    );
    sockets[0]?.emit('Target.targetCreated', { targetInfo: { targetId: 'p', type: 'page' } });
    await browsers.watch('task-1', 800, 600, 1, () => undefined);
    await browsers.close('task-1');

    // Assert
    expect([failure, sockets.map((socket) => socket.closed)]).toEqual([undefined, [true, true]]);
  });

  it('says when the task has no browser, or it cannot be reached, or will not be watched', async () => {
    // Arrange
    const none = setup();
    const unreachable = setup({ connectFails: true });
    await unreachable.browsers.open(place('task-1'));
    const refusing = setup({ failOn: 'Target.setDiscoverTargets' });
    await refusing.browsers.open(place('task-1'));

    // Act
    const failures = [
      (await none.browsers.watch('task-1', 1, 1, 1, () => undefined))[1],
      (await unreachable.browsers.watch('task-1', 1, 1, 1, () => undefined))[1],
      (await refusing.browsers.watch('task-1', 1, 1, 1, () => undefined))[1],
    ];

    // Assert
    expect([failures.map((failure) => failure?.message), refusing.sockets[0]?.closed]).toEqual([
      [
        'This task has no test browser now.',
        'Nothing listens at ws://127.0.0.1:9000/devtools/browser/x.',
        'Target closed',
      ],
      true,
    ]);
  });
});

describe('ChromeTestBrowsers test runs', () => {
  const settle = async (rounds = 20) => {
    for (let i = 0; i < rounds; i += 1) await new Promise((resolve) => setTimeout(resolve, 2));
  };

  function runSetup({ found = [] as (string | undefined)[], failing = [] as string[] } = {}) {
    const endpoints: string[] = [];
    const sockets: FakeCdpSocket[] = [];
    const runs: PlaywrightRunRequest[] = [];
    const finishes: ((report: TestRunReport) => void)[] = [];
    let asked = 0;
    const browsers = browsersWith(ROOT, {
      chromePath: () => '/usr/bin/chrome',
      launch: async () => Ok(fakeChrome(9000).launch),
      remove: async () => undefined,
      connect: async (endpoint) => {
        endpoints.push(endpoint);
        if (failing.includes(endpoint)) {
          failing.splice(failing.indexOf(endpoint), 1);
          return Fail(new BrowserFailure('Gone.'));
        }
        const socket = new FakeCdpSocket((call) =>
          call.method === 'Target.getTargets'
            ? { targetInfos: [] }
            : call.method === 'Target.attachToTarget'
              ? { sessionId: 's' }
              : {},
        );
        sockets.push(socket);
        return Ok(new CdpConnection(socket));
      },
      runTests: (run) =>
        new Promise((resolve) => {
          runs.push(run);
          finishes.push((report) => resolve(Ok(report)));
        }),
      freePort: async () => 9333,
      browserAt: async () => found[asked++] ?? found.at(-1),
      pollMs: 1,
    });
    return { browsers, endpoints, sockets, runs, finishes };
  }

  const page = (socket: FakeCdpSocket | undefined) => {
    socket?.emit('Target.targetCreated', {
      targetInfo: { targetId: 'p', type: 'page', url: 'http://localhost/' },
    });
  };
  const picture = (socket: FakeCdpSocket | undefined) =>
    socket?.emit('Page.screencastFrame', { data: 'eA', sessionId: 1, metadata: {} }, 's');

  it('shows the watchers the run’s browser while it runs, then the agent’s own again, telling where it is', async () => {
    // Arrange
    const { browsers, endpoints, runs, finishes } = runSetup({ found: [undefined, 'ws://run'] });
    await browsers.open(place('task-1'));
    const sources: (string | undefined)[] = [];
    await browsers.watch('task-1', 640, 480, 1, (frame) => sources.push(frame.source));

    // Act
    const heard: string[] = [];
    const running = browsers.runTests('task-1', '/work/shop', ['cart.spec.ts'], (endpoint) =>
      heard.push(endpoint),
    );
    await settle();
    const during = [...endpoints];
    finishes[0]?.({ exitCode: 1, output: '1 failed' });
    const [report] = await running;

    // Assert
    expect({ runs, during, after: endpoints, report, heard }).toEqual({
      heard: ['ws://run'],
      runs: [{ cwd: '/work/shop', args: ['cart.spec.ts'], port: 9333 }],
      during: ['ws://127.0.0.1:9000/devtools/browser/x', 'ws://run'],
      after: [
        'ws://127.0.0.1:9000/devtools/browser/x',
        'ws://run',
        'ws://127.0.0.1:9000/devtools/browser/x',
      ],
      report: { exitCode: 1, output: '1 failed' },
    });
  });

  it('tells which browser each picture is of', async () => {
    // Arrange
    const { browsers, sockets, finishes } = runSetup({ found: ['ws://run'] });
    await browsers.open(place('task-1'));
    const sources: (string | undefined)[] = [];
    await browsers.watch('task-1', 640, 480, 1, (frame) => sources.push(frame.source));
    page(sockets[0]);
    await settle(2);
    picture(sockets[0]);

    // Act
    const running = browsers.runTests('task-1', '/work/shop', []);
    await settle();
    page(sockets[1]);
    await settle(2);
    picture(sockets[1]);
    finishes[0]?.({ exitCode: 0, output: '' });
    await running;

    // Assert
    expect(sources).toEqual(['browser', 'testRun']);
  });

  it('lets a run be watched before the task has a browser of its own', async () => {
    // Arrange
    const { browsers, endpoints, finishes } = runSetup({
      found: [undefined, undefined, 'ws://run'],
    });
    const running = browsers.runTests('task-1', '/work/shop', []);

    // Act
    const [, failure] = await browsers.watch('task-1', 640, 480, 1, () => undefined);
    await settle();
    finishes[0]?.({ exitCode: 0, output: '' });
    await running;

    // Assert
    expect({ failure, endpoints }).toEqual({ failure: undefined, endpoints: ['ws://run'] });
  });

  it('looks for the run’s browser again when it closes or cannot be reached', async () => {
    // Arrange
    const { browsers, endpoints, sockets, finishes } = runSetup({
      found: ['ws://run'],
      failing: ['ws://run'],
    });
    await browsers.open(place('task-1'));
    await browsers.watch('task-1', 640, 480, 1, () => undefined);

    // Act
    const running = browsers.runTests('task-1', '/work/shop', []);
    await settle();
    sockets[1]?.drop();
    await settle();
    finishes[0]?.({ exitCode: 0, output: '' });
    await running;

    // Assert
    expect(endpoints.filter((endpoint) => endpoint === 'ws://run')).toHaveLength(3);
  });

  it('runs without watchers, and a run started again takes over from the first', async () => {
    // Arrange
    const { browsers, finishes, endpoints } = runSetup({ found: ['ws://run'] });

    // Act
    const first = browsers.runTests('task-1', '/work/shop', []);
    await settle(3);
    const second = browsers.runTests('task-1', '/work/shop', []);
    await settle(3);
    finishes[0]?.({ exitCode: 0, output: 'first' });
    finishes[1]?.({ exitCode: 0, output: 'second' });
    const reports = [(await first)[0], (await second)[0]];

    // Assert
    expect({ outputs: reports.map((report) => report?.output), endpoints }).toEqual({
      outputs: ['first', 'second'],
      endpoints: [],
    });
  });

  it('stops looking once the run is over, even when its browser shows up just then', async () => {
    // Arrange
    let finish: (report: TestRunReport) => void = () => undefined;
    const connected: string[] = [];
    const browsers = browsersWith(ROOT, {
      connect: async (endpoint) => {
        connected.push(endpoint);
        return Ok(new CdpConnection(new FakeCdpSocket(() => ({ targetInfos: [] }))));
      },
      runTests: () =>
        new Promise((resolve) => {
          finish = (report) => resolve(Ok(report));
        }),
      freePort: async () => 9333,
      browserAt: async () => {
        finish({ exitCode: 0, output: '' });
        return 'ws://run';
      },
      pollMs: 1,
    });
    await browsers.watch('task-1', 1, 1, 1, () => undefined).catch(() => undefined);

    // Act
    const running = browsers.runTests('task-1', '/work/shop', []);
    await browsers.watch('task-1', 1, 1, 1, () => undefined);
    await running;
    await settle(3);

    // Assert
    expect(connected).toEqual([]);
  });

  it('lets go of the agent’s browser when its connection drops, and of a screen it replaced', async () => {
    // Arrange
    const { browsers, sockets } = runSetup();
    await browsers.open(place('task-1'));
    await browsers.watch('task-1', 640, 480, 1, () => undefined);
    await browsers.watch('task-1', 640, 480, 1, () => undefined);

    // Act
    sockets[0]?.drop();
    sockets[1]?.drop();
    const [, failure] = await browsers.watch('task-1', 640, 480, 1, () => undefined);

    // Assert
    expect({ failure, connections: sockets.length }).toEqual({
      failure: undefined,
      connections: 3,
    });
  });

  it('runs the project’s Playwright, finds a port and looks for the browser by default', async () => {
    // Arrange
    const browsers = browsersWith(ROOT, { pollMs: 1 });

    // Act
    const [, failure] = await browsers.runTests('task-1', join('/nonexistent', 'shop'), []);

    // Assert
    expect(failure?.message).toMatch(/There is no Playwright config/);
  });
});

describe('ChromeTestBrowsers connecting by default', () => {
  it('says when nothing listens where the browser said it would', async () => {
    // Arrange
    const browsers = browsersWith(ROOT, {
      chromePath: () => '/usr/bin/chrome',
      launch: async () => Ok(fakeChrome(1).launch),
      remove: async () => undefined,
    });
    await browsers.open(place('task-1'));

    // Act
    const [, failure] = await browsers.watch('task-1', 1, 1, 1, () => undefined);

    // Assert
    expect(failure).toBeInstanceOf(BrowserFailure);
  });
});

describe('ChromeTestBrowsers finding Playwright’s MCP server', () => {
  it('finds the server installed with the office', () => {
    // Act
    const cli = browsersWith(ROOT).cli();

    // Assert
    expect([cli.endsWith(join('@playwright', 'mcp', 'cli.js')), existsSync(cli)]).toEqual([
      true,
      true,
    ]);
  });

  it('finds it next to the package it resolves', () => {
    // Arrange
    class Elsewhere extends ChromeTestBrowsers {
      protected override resolvePackage(): string {
        return join('/x', 'node_modules', '@playwright', 'mcp', 'package.json');
      }
    }
    const runtime = new NodeRuntime();
    const browsers = new Elsewhere(
      folderAt(ROOT),
      new ChromeLocations(),
      mock<ChromeProcess>(),
      new QuietRemover(),
      runtime,
      new CdpSockets(),
      new PlaywrightRun(runtime),
      new CdpFields(),
      new StoredIds(),
      new FileSystemErrors(),
    );

    // Act
    const cli = browsers.cli();

    // Assert
    expect(cli).toBe(join('/x', 'node_modules', '@playwright', 'mcp', 'cli.js'));
  });
});
