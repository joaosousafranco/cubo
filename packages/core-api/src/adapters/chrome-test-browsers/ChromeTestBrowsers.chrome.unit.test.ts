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
  it('gives a Playwright MCP server that drives the task’s own Chrome', async () => {
    // Arrange
    const root = mkdtempSync(join(tmpdir(), 'xpo-test-browsers-'));
    const browsers = realBrowsers(root);
    const [browser, failure] = await browsers.open({ floorId: 'floor-1', taskId: 'task-1' });
    if (!browser) throw new Error(String(failure?.message));
    const client = stdioClient(browser.server.command, browser.server.args);
    const page = `data:text/html,${encodeURIComponent('<title>Probe</title><h1>Hello</h1>')}`;

    // Act
    await client.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'cubo-test', version: '1' },
    });
    client.notify('notifications/initialized');
    const listed = JSON.stringify(await client.request('tools/list', {}));
    const navigated = JSON.stringify(
      await client.request('tools/call', { name: 'browser_navigate', arguments: { url: page } }),
    );
    const framed = new Promise<string>((resolve) => {
      void browsers.watch('task-1', 640, 480, 1, (frame) => resolve(frame.data));
    });
    const picture = await framed;
    client.stop();
    await browsers.closeAll();

    // Assert
    expect([
      listed.includes('browser_navigate'),
      navigated.includes('Page Title: Probe'),
      picture.startsWith('/9j/'),
      existsSync(join(root, 'floors', 'floor-1', 'tasks', 'task-1', 'test-browser')),
    ]).toEqual([true, true, true, false]);
    rmSync(root, { recursive: true, force: true });
  }, 60000);
});
