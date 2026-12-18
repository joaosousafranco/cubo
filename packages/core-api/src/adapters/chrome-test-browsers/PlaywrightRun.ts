import { spawn } from 'node:child_process';
import { readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { type AddressInfo, createServer } from 'node:net';
import { join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { BrowserFailure } from '../../domain/models/BrowserFailure';
import type { TestRunReport } from '../../domain/ports/TestBrowsers';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NodeRuntime } from '../node-runtime/NodeRuntime';

/** The names Playwright looks for, in its own order. */
export const PLAYWRIGHT_CONFIGS = [
  'playwright.config.ts',
  'playwright.config.js',
  'playwright.config.mts',
  'playwright.config.mjs',
  'playwright.config.cts',
  'playwright.config.cjs',
] as const;

/** Where the run's browser tells its debugging port. */
export const DEBUG_PORT_VARIABLE = 'CUBO_TEST_DEBUG_PORT';

/** The most of a run's output an agent reads back: its end, where the summary is. */
export const MAX_RUN_OUTPUT = 12_000;

/** A run that takes longer than this is stopped. */
export const RUN_TIMEOUT_MS = 15 * 60_000;

/** What to run: the project's folder, the arguments for its Playwright, and the port its browser opens. */
export type PlaywrightRunRequest = {
  readonly cwd: string;
  readonly args: readonly string[];
  readonly port: number;
};

/** The project's own Playwright tests, run with its own Playwright in its folder, where the office can watch them. */
@Injectable()
export class PlaywrightRun {
  protected readonly timeoutMs: number = RUN_TIMEOUT_MS;

  constructor(private readonly node: NodeRuntime) {}

  /** What the tests printed and how they ended. */
  async run({
    cwd,
    args,
    port,
  }: PlaywrightRunRequest): Promise<Result<TestRunReport, BrowserFailure>> {
    const names = await readdir(cwd).catch(() => []);
    const base = this.configIn(names);
    if (!base)
      return Fail(
        new BrowserFailure(`There is no Playwright config (playwright.config.*) in ${cwd}.`),
      );
    const cli = this.resolveFrom(cwd, '@playwright/test/cli');
    if (!cli)
      return Fail(
        new BrowserFailure('This project does not have Playwright (@playwright/test) installed.'),
      );
    const config = this.watchedConfig(base);
    const configPath = join(cwd, config.file);
    await writeFile(configPath, config.source);
    const timeoutMs = this.timeoutMs;
    const report = await new Promise<TestRunReport>((resolve) => {
      let output = '';
      const child = spawn(
        this.node.command,
        [cli, 'test', '--config', configPath, '--reporter=line', ...args],
        {
          cwd,
          env: { ...process.env, ...this.node.env, CI: '1', [DEBUG_PORT_VARIABLE]: String(port) },
          windowsHide: true,
        },
      );
      const heard = (data: Buffer) => {
        output = this.tailOf(output + data.toString('utf8'), MAX_RUN_OUTPUT * 2);
      };
      child.stdout.on('data', heard);
      child.stderr.on('data', heard);
      const timer = setTimeout(() => {
        output += `\n[Stopped after ${Math.round(timeoutMs / 1000)} s.]`;
        child.kill();
      }, timeoutMs);
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ exitCode: code ?? 1, output: this.tailOf(output) });
      });
    });
    await rm(configPath, { force: true });
    return Ok(report);
  }

  /** The project's Playwright config, of the files in its folder. */
  configIn(names: readonly string[]): string | undefined {
    return PLAYWRIGHT_CONFIGS.find((name) => names.includes(name));
  }

  /**
   * A config that runs the project's own with one worker and Chromium's debugging port open, so the office can watch the
   * run. It lives beside the project's config, so every path in it means what it meant.
   */
  watchedConfig(base: string): { readonly file: string; readonly source: string } {
    const typed = /\.[mc]?ts$/.test(base);
    return {
      file: `.cubo-tests.config.${typed ? 'ts' : 'mjs'}`,
      source: [
        `import base from './${base}';`,
        `const port = process.env.${DEBUG_PORT_VARIABLE};`,
        `const chromium = (use) => (use?.browserName ?? use?.defaultBrowserType ?? 'chromium') === 'chromium';`,
        'const watched = (use) => {',
        '  if (!chromium(use)) return use;',
        '  const options = use?.launchOptions ?? {};',
        '  const args = [...(options.args ?? []), "--remote-debugging-port=" + port];',
        '  return { ...use, launchOptions: { ...options, args } };',
        '};',
        'export default {',
        '  ...base,',
        '  workers: 1,',
        '  fullyParallel: false,',
        '  use: watched(base.use),',
        '  ...(base.projects',
        '    ? { projects: base.projects.map((project) => ({ ...project, use: watched({ ...base.use, ...project.use }) })) }',
        '    : {}),',
        '};',
        '',
      ].join('\n'),
    };
  }

  /** The end of a long output, marked as cut. */
  tailOf(output: string, limit = MAX_RUN_OUTPUT): string {
    return output.length <= limit ? output : `…${output.slice(output.length - limit + 1)}`;
  }

  /** A port nobody listens on now, for the run's browser. */
  freePort(): Promise<number> {
    return new Promise((resolve) => {
      const server = createServer();
      server.listen(0, '127.0.0.1', () => {
        const port = this.portOf(server.address());
        server.close(() => resolve(port));
      });
    });
  }

  /** The port a server listens on; none for a pipe or a server that is not listening. */
  portOf(address: string | AddressInfo | null): number {
    return typeof address === 'object' && address ? address.port : 0;
  }

  /** The DevTools address of the browser on that port, once it listens. */
  async browserAt(port: number): Promise<string | undefined> {
    try {
      const response = await this.fetch(`http://127.0.0.1:${port}/json/version`, {
        signal: AbortSignal.timeout(1000),
      });
      const body: unknown = await response.json();
      return typeof body === 'object' &&
        body &&
        'webSocketDebuggerUrl' in body &&
        typeof body.webSocketDebuggerUrl === 'string'
        ? body.webSocketDebuggerUrl
        : undefined;
    } catch {
      return undefined;
    }
  }

  protected resolveFrom(cwd: string, request: string): string | undefined {
    try {
      return createRequire(join(cwd, 'package.json')).resolve(request);
    } catch {
      return undefined;
    }
  }

  protected fetch(url: string, init: RequestInit): Promise<Response> {
    return fetch(url, init);
  }
}
