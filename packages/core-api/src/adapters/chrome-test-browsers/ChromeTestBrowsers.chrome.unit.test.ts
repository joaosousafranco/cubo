import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { mock } from '@jsfsi-core/ts-crossplatform';

import type { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import { StoredIds } from '../../domain/models/StoredIds';
import { CdpFields } from '../cdp-fields/CdpFields';
import { CdpSockets } from '../cdp-sockets/CdpSockets';
import { ChromeLocations } from '../chrome-locations/ChromeLocations';
import { ChromeProcess } from '../chrome-process/ChromeProcess';
import { ProfileHolders } from '../chrome-process/ProfileHolders';
import { FileSystemErrors } from '../file-system-errors/FileSystemErrors';
import { NodeProcesses } from '../node-processes/NodeProcesses';
import { NodeRuntime } from '../node-runtime/NodeRuntime';
import { QuietRemover } from '../quiet-remover/QuietRemover';
import { ChromeTestBrowsers } from './ChromeTestBrowsers';
import { PlaywrightRun } from './PlaywrightRun';

// Chrome's helper processes can outlive the browser and still write into its profile for a moment after it has
// ended, so the removal tries again on a folder that filled up meanwhile (ENOTEMPTY, EBUSY) rather than fail. The
// waits grow by 50 ms a try, about 1 s at most, well inside the test's own time.
const REMOVE_AGAIN = { recursive: true, force: true, maxRetries: 6, retryDelay: 50 };

const chrome = new ChromeLocations().find();

/** Test browsers under `root`, with this computer's own Chrome and Playwright. */
function realBrowsers(root: string): ChromeTestBrowsers {
  const runtime = new NodeRuntime();
  return new ChromeTestBrowsers(
    mock<OfficeDataFolder>({
      path: (...segments: string[]) => join(root, ...segments),
      floorPath: (floorId: string, ...segments: string[]) =>
        join(root, 'floors', floorId, ...segments),
    }),
    new ChromeLocations(),
    new ChromeProcess(new ProfileHolders(new NodeProcesses())),
    new QuietRemover(),
    runtime,
    new CdpSockets(),
    new PlaywrightRun(runtime),
    new CdpFields(),
    new StoredIds(),
    new FileSystemErrors(),
  );
}

/** Talks JSON-RPC, one message a line, to an MCP server over stdio. */
function stdioClient(command: string, args: readonly string[]) {
  const child = spawn(command, [...args], { stdio: ['pipe', 'pipe', 'ignore'] });
  const waiting = new Map<number, (message: unknown) => void>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message: unknown = JSON.parse(line);
    if (
      typeof message === 'object' &&
      message &&
      'id' in message &&
      typeof message.id === 'number'
    ) {
      waiting.get(message.id)?.(message);
    }
  });
  let next = 0;
  return {
    request(method: string, params: unknown): Promise<unknown> {
      next += 1;
      const id = next;
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      return new Promise((resolve) => waiting.set(id, resolve));
    },
    notify(method: string) {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
    },
    stop: () => child.kill(),
  };
}

describe.skipIf(!chrome)('ChromeTestBrowsers with this computer’s Chrome', () => {
  // One Chrome launch and one MCP server for the file.
  let root: string;
  let browsers: ChromeTestBrowsers;
  let client: ReturnType<typeof stdioClient>;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'xpo-test-browsers-'));
    browsers = realBrowsers(root);
    const [browser, failure] = await browsers.open({ floorId: 'floor-1', taskId: 'task-1' });
    if (!browser) throw new Error(String(failure?.message));
    client = stdioClient(browser.server.command, browser.server.args);
    await client.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'cubo-test', version: '1' },
    });
    client.notify('notifications/initialized');
  });

  afterAll(async () => {
    client.stop();
    await browsers.closeAll();
    rmSync(root, REMOVE_AGAIN);
  });

  it('gives a Playwright MCP server that drives the task’s own Chrome', async () => {
    // Arrange
    const page = `data:text/html,${encodeURIComponent('<title>Probe</title><h1>Hello</h1>')}`;

    // Act
    const listed = JSON.stringify(await client.request('tools/list', {}));
    const navigated = JSON.stringify(
      await client.request('tools/call', { name: 'browser_navigate', arguments: { url: page } }),
    );

    // Assert
    expect([listed.includes('browser_navigate'), navigated.includes('Page Title: Probe')]).toEqual([
      true,
      true,
    ]);
  });

  it('watches the page as pictures', async () => {
    // Act
    const picture = await new Promise<string>((resolve) => {
      void browsers.watch('task-1', 640, 480, 1, (frame) => resolve(frame.data));
    });

    // Assert
    expect(picture.startsWith('/9j/')).toBe(true);
  });

  it('removes the task’s browser folder once closed', async () => {
    // Arrange
    const folder = join(root, 'floors', 'floor-1', 'tasks', 'task-1', 'test-browser');
    const existedBefore = existsSync(folder);

    // Act
    await browsers.closeAll();

    // Assert
    expect([existedBefore, existsSync(folder)]).toEqual([true, false]);
  });
});
