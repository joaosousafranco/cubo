import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { findChrome } from './ChromeLocations';
import { ChromeTestBrowsers } from './ChromeTestBrowsers';

const chrome = findChrome(process.platform, process.env, existsSync);

/** Talks JSON-RPC, one message a line, to an MCP server over stdio. */
function stdioClient(command: string, args: readonly string[]) {
  const child = spawn(command, [...args], { stdio: ['pipe', 'pipe', 'ignore'] });
  const waiting = new Map<number, (message: unknown) => void>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const message: unknown = JSON.parse(line);
    if (typeof message === 'object' && message && 'id' in message && typeof message.id === 'number') {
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
    const browsers = new ChromeTestBrowsers(root);
    const [browser, failure] = await browsers.open('task-1');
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
      void browsers.watch('task-1', 640, 480, (frame) => resolve(frame.data));
    });
    const picture = await framed;
    client.stop();
    await browsers.closeAll();

    // Assert
    expect([
      listed.includes('browser_navigate'),
      navigated.includes('Page Title: Probe'),
      picture.startsWith('/9j/'),
      existsSync(root),
    ]).toEqual([true, true, true, false]);
    rmSync(root, { recursive: true, force: true });
  }, 60000);
});
