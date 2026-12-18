import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NodeRuntime } from '../node-runtime/NodeRuntime';
import { DEBUG_PORT_VARIABLE, PlaywrightRun } from './PlaywrightRun';

/** A stand-in for Playwright's command line: prints what it was given, and ends as asked. */
const STUB_CLI = `
const fs = require('node:fs');
const config = process.argv[process.argv.indexOf('--config') + 1];
console.log(JSON.stringify({ args: process.argv.slice(2), port: process.env.${DEBUG_PORT_VARIABLE}, ci: process.env.CI, asNode: process.env.ELECTRON_RUN_AS_NODE, configWritten: fs.existsSync(config) }));
console.error('on stderr');
if (process.argv.includes('--hang')) setInterval(() => {}, 1000);
else process.exit(process.argv.includes('--fail') ? 1 : 0);
`;

async function project({ config = 'playwright.config.ts', playwright = true } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'pw-run-'));
  if (config) await writeFile(join(dir, config), 'export default {};');
  if (playwright) {
    await mkdir(join(dir, 'node_modules', '@playwright', 'test'), { recursive: true });
    await writeFile(join(dir, 'node_modules', '@playwright', 'test', 'cli.js'), STUB_CLI);
  }
  return dir;
}

/** A run that finds the stand-in Playwright, through the given Node.js, and stops after the given time. */
function stubbedRun(node: NodeRuntime = new NodeRuntime(), timeoutMs = 15 * 60_000): PlaywrightRun {
  class StubbedRun extends PlaywrightRun {
    protected override readonly timeoutMs = timeoutMs;

    protected override resolveFrom(cwd: string): string | undefined {
      return join(cwd, 'node_modules', '@playwright', 'test', 'cli.js');
    }
  }
  return new StubbedRun(node);
}

/** A run whose requests for the browser's address are answered with the body. */
function answeredRun(body: unknown): PlaywrightRun {
  class AnsweredRun extends PlaywrightRun {
    protected override async fetch(): Promise<Response> {
      return Response.json(body);
    }
  }
  return new AnsweredRun(new NodeRuntime());
}

const playwright = new PlaywrightRun(new NodeRuntime());

describe('PlaywrightRun', () => {
  const made: string[] = [];
  beforeEach(() => {
    // The desktop app's marker must reach Playwright only when the office's Node.js asks for it, never from the shell.
    vi.stubEnv('ELECTRON_RUN_AS_NODE', undefined);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  describe('playwrightConfigIn', () => {
    it('finds the project’s config as Playwright would', () => {
      // Act
      const found = [
        playwright.configIn(['README.md', 'playwright.config.mjs', 'playwright.config.ts']),
        playwright.configIn(['package.json']),
      ];

      // Assert
      expect(found).toEqual(['playwright.config.ts', undefined]);
    });
  });

  describe('watchedConfig', () => {
    it('wraps the project’s config, typed like it, with one worker and the debugging port on Chromium', () => {
      // Act
      const typed = playwright.watchedConfig('playwright.config.mts');
      const plain = playwright.watchedConfig('playwright.config.cjs');

      // Assert
      expect({
        files: [typed.file, plain.file],
        imports: plain.source.split('\n')[0],
        port: typed.source.includes(`process.env.${DEBUG_PORT_VARIABLE}`),
        flag: typed.source.includes('--remote-debugging-port='),
        workers: typed.source.includes('workers: 1,'),
      }).toEqual({
        files: ['.cubo-tests.config.ts', '.cubo-tests.config.mjs'],
        imports: "import base from './playwright.config.cjs';",
        port: true,
        flag: true,
        workers: true,
      });
    });

    it('opens the port on Chromium projects only, keeping their own launch options', async () => {
      // Arrange
      const dir = await mkdtemp(join(tmpdir(), 'pw-config-'));
      made.push(dir);
      await writeFile(
        join(dir, 'playwright.config.mjs'),
        `export default { testDir: 'e2e', use: { launchOptions: { args: ['--lang=pt'] } }, projects: [
          { name: 'chrome' }, { name: 'firefox', use: { browserName: 'firefox' } },
          { name: 'phone', use: { defaultBrowserType: 'webkit' } } ] };`,
      );
      const { file, source } = playwright.watchedConfig('playwright.config.mjs');
      await writeFile(join(dir, file), source);
      await writeFile(join(dir, 'package.json'), '{"type":"module"}');
      process.env[DEBUG_PORT_VARIABLE] = '9333';

      // Act
      const { default: config } = await import(join(dir, file));

      // Assert
      expect({
        testDir: config.testDir,
        workers: config.workers,
        args: config.use.launchOptions.args,
        projects: config.projects.map(
          (p: { name: string; use: { launchOptions?: { args: string[] } } }) =>
            p.use.launchOptions?.args,
        ),
      }).toEqual({
        testDir: 'e2e',
        workers: 1,
        args: ['--lang=pt', '--remote-debugging-port=9333'],
        projects: [['--lang=pt', '--remote-debugging-port=9333'], ['--lang=pt'], ['--lang=pt']],
      });
    });

    it('leaves a config without projects without them, and a Firefox one alone', async () => {
      // Arrange
      const dir = await mkdtemp(join(tmpdir(), 'pw-config-'));
      made.push(dir);
      await writeFile(
        join(dir, 'playwright.config.mjs'),
        `export default { use: { browserName: 'firefox' } };`,
      );
      const { file, source } = playwright.watchedConfig('playwright.config.mjs');
      await writeFile(join(dir, file), source);
      await writeFile(join(dir, 'package.json'), '{"type":"module"}');

      // Act
      const { default: config } = await import(join(dir, file));

      // Assert
      expect(config).toEqual({ use: { browserName: 'firefox' }, workers: 1, fullyParallel: false });
    });
  });

  describe('tailOf', () => {
    it('keeps the end of a long output', () => {
      // Act
      const tails = [playwright.tailOf('short', 10), playwright.tailOf('0123456789abc', 5)];

      // Assert
      expect(tails).toEqual(['short', '…9abc']);
    });
  });

  describe('runPlaywright', () => {
    it('runs the project’s own Playwright with the watched config, and cleans it up', async () => {
      // Arrange
      const dir = await project();
      made.push(dir);

      // Act
      const [report] = await stubbedRun().run({
        cwd: dir,
        args: ['cart.spec.ts', '--fail'],
        port: 9333,
      });

      // Assert
      const printed = JSON.parse(report?.output.split('\n')[0] ?? '{}');
      expect({
        exitCode: report?.exitCode,
        printed,
        stderr: report?.output.includes('on stderr'),
        left: await readdir(dir),
      }).toEqual({
        exitCode: 1,
        printed: {
          args: [
            'test',
            '--config',
            join(dir, '.cubo-tests.config.ts'),
            '--reporter=line',
            'cart.spec.ts',
            '--fail',
          ],
          port: '9333',
          ci: '1',
          configWritten: true,
        },
        stderr: true,
        left: ['node_modules', 'playwright.config.ts'],
      });
    });

    it('runs Playwright with what the office’s Node.js needs, such as the desktop app’s marker', async () => {
      // Arrange
      const dir = await project();
      made.push(dir);
      class DesktopNode extends NodeRuntime {
        protected override readonly versions = { electron: '1' };
      }

      // Act
      const [report] = await stubbedRun(new DesktopNode()).run({ cwd: dir, args: [], port: 1 });

      // Assert
      expect(JSON.parse(report?.output.split('\n')[0] ?? '{}').asNode).toBe('1');
    });

    it('stops a run that takes too long', async () => {
      // Arrange
      const dir = await project();
      made.push(dir);

      // Act
      const [report] = await stubbedRun(new NodeRuntime(), 300).run({
        cwd: dir,
        args: ['--hang'],
        port: 1,
      });

      // Assert
      expect({
        exitCode: report?.exitCode,
        stopped: report?.output.endsWith('[Stopped after 0 s.]'),
      }).toEqual({
        exitCode: 1,
        stopped: true,
      });
    });

    it('says when the project has no config or no Playwright', async () => {
      // Arrange
      const noConfig = await project({ config: '' });
      const noPlaywright = await project({ playwright: false });
      made.push(noConfig, noPlaywright);

      // Act
      const failures = [
        (await playwright.run({ cwd: join(noConfig, 'missing'), args: [], port: 1 }))[1],
        (await playwright.run({ cwd: noConfig, args: [], port: 1 }))[1],
        (await playwright.run({ cwd: noPlaywright, args: [], port: 1 }))[1],
      ];

      // Assert
      expect(failures.map((failure) => failure?.message)).toEqual([
        `There is no Playwright config (playwright.config.*) in ${join(noConfig, 'missing')}.`,
        `There is no Playwright config (playwright.config.*) in ${noConfig}.`,
        'This project does not have Playwright (@playwright/test) installed.',
      ]);
    });

    it('finds the project’s Playwright by default', async () => {
      // Arrange
      const dir = await project();
      made.push(dir);
      await writeFile(
        join(dir, 'node_modules', '@playwright', 'test', 'package.json'),
        '{"name":"@playwright/test","exports":{"./cli":"./cli.js"}}',
      );

      // Act
      const [report] = await playwright.run({ cwd: dir, args: [], port: 1 });

      // Assert
      expect({
        exitCode: report?.exitCode,
        cleaned: existsSync(join(dir, '.cubo-tests.config.ts')),
      }).toEqual({
        exitCode: 0,
        cleaned: false,
      });
    });
  });

  describe('freePort and browserAt', () => {
    it('finds a port nobody uses, where no browser answers', async () => {
      // Act
      const port = await playwright.freePort();

      // Assert
      expect({ port: port > 0, browser: await playwright.browserAt(port) }).toEqual({
        port: true,
        browser: undefined,
      });
    });

    it('reads no port off a pipe or a server that is not listening', () => {
      // Act
      const ports = [
        playwright.portOf('/tmp/pipe'),
        playwright.portOf(null),
        playwright.portOf({ address: '::', family: 'IPv6', port: 80 }),
      ];

      // Assert
      expect(ports).toEqual([0, 0, 80]);
    });

    it('reads the browser’s DevTools address once it answers', async () => {
      // Arrange
      const bodies = [
        { webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/browser/x' },
        { Browser: 'Chrome' },
        null,
      ];

      // Act
      const found = [
        ...(await Promise.all(bodies.map((body) => answeredRun(body).browserAt(9222)))),
        await answeredRun({ webSocketDebuggerUrl: 7 }).browserAt(9222),
      ];

      // Assert
      expect(found).toEqual([
        'ws://127.0.0.1:9222/devtools/browser/x',
        undefined,
        undefined,
        undefined,
      ]);
    });
  });
});
