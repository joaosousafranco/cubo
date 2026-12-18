import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
import { spawn } from 'cross-spawn';

import { BrowserFailure } from '../../domain/models/BrowserFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PID_FILE, ProfileHolders } from './ProfileHolders';

/** A Chrome that started: where its DevTools listen, and how to end it. */
export type ChromeLaunch = {
  readonly endpoint: string;
  readonly exited: Promise<void>;
  stop(): void;
};

/** A started Chrome program, as far as the office follows it. */
export type ChromeChild = {
  readonly pid?: number;
  once(event: 'exit' | 'error', listener: (error?: unknown) => void): unknown;
  kill(): unknown;
};

const PORT_FILE = 'DevToolsActivePort';

/** How long Chrome gets to open its DevTools. */
const LAUNCH_TIMEOUT_MS = 15_000;

/** How often the office looks for its port file meanwhile. */
const POLL_MS = 100;

const STOPPED = 'Chrome stopped as it started.';

/**
 * Starts headless Chrome with its own profile and waits until it says, in its profile's port file, where its DevTools
 * listen. A Chrome that stops as it starts usually found its profile held by one the office left running: that one is
 * ended and Chrome starts once more.
 */
@Injectable()
export class ChromeProcess {
  protected readonly timeoutMs: number = LAUNCH_TIMEOUT_MS;
  protected readonly pollMs: number = POLL_MS;

  constructor(private readonly holders: ProfileHolders) {}

  async launch(path: string, profileDir: string): Promise<Result<ChromeLaunch, BrowserFailure>> {
    const first = await this.attempt(path, profileDir);
    const [, failure] = first;
    if (failure?.message !== STOPPED) return first;
    if (!(await this.holders.free(profileDir))) {
      return Fail(
        new BrowserFailure(
          `${STOPPED} Another Chrome may hold its profile in ${profileDir}. The user's own Chrome uses a profile of ` +
            'its own, so it is not the cause.',
        ),
      );
    }
    return this.attempt(path, profileDir);
  }

  /** Headless Chrome with its own profile, DevTools on a free port, and nothing that phones home or asks questions. */
  args(profileDir: string): string[] {
    return [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-networking',
      '--disable-sync',
      '--disable-component-update',
      '--mute-audio',
      '--hide-scrollbars',
      '--window-size=1280,800',
      'about:blank',
    ];
  }

  /** Where a Chrome that wrote its port file listens, or undefined when the file is not there or not complete yet. */
  endpointOf(portFile: string | undefined): string | undefined {
    const [port, path] = (portFile ?? '').split(/\r?\n/);
    return port && /^\d+$/.test(port.trim()) && path?.startsWith('/devtools/browser/')
      ? `ws://127.0.0.1:${port.trim()}${path.trim()}`
      : undefined;
  }

  protected spawn(command: string, args: readonly string[]): ChromeChild {
    return spawn(command, [...args], { stdio: 'ignore' });
  }

  protected read(path: string): Promise<string | undefined> {
    return readFile(path, 'utf8').catch(() => undefined);
  }

  private async attempt(
    path: string,
    profileDir: string,
  ): Promise<Result<ChromeLaunch, BrowserFailure>> {
    const portFile = join(profileDir, PORT_FILE);
    await mkdir(profileDir, { recursive: true });
    await rm(portFile, { force: true });
    let child: ChromeChild;
    try {
      child = this.spawn(path, this.args(profileDir));
    } catch (error) {
      return Fail(new BrowserFailure(this.wouldNotStart(error)));
    }
    let ended = false;
    let startError: unknown;
    const exited = new Promise<void>((resolve) => {
      const end = () => {
        ended = true;
        resolve();
      };
      child.once('exit', end);
      // A program that is not there never starts, so it never exits either.
      child.once('error', (error) => {
        startError = error;
        end();
      });
    });
    const stop = () => {
      if (!ended) child.kill();
    };
    // So an office that stops abruptly can end this Chrome when it starts again.
    if (child.pid) await writeFile(join(profileDir, PID_FILE), String(child.pid));
    const deadline = Date.now() + this.timeoutMs;
    while (!ended) {
      const endpoint = this.endpointOf(await this.read(portFile));
      if (endpoint) return Ok({ endpoint, exited, stop });
      if (Date.now() >= deadline) {
        stop();
        return Fail(new BrowserFailure('Chrome did not open its DevTools in time.'));
      }
      await new Promise((resolve) => setTimeout(resolve, this.pollMs));
    }
    return Fail(
      new BrowserFailure(startError === undefined ? STOPPED : this.wouldNotStart(startError)),
    );
  }

  private wouldNotStart(error: unknown): string {
    return `Chrome would not start: ${error instanceof Error ? error.message : String(error)}`;
  }
}
