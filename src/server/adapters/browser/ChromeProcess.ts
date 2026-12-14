import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { spawn as crossSpawn } from 'cross-spawn';

import { BrowserFailure } from '../../domain/models/browser/failures/BrowserFailure';
import { freeProfile, PID_FILE } from './ProfileHolders';

/** A Chrome that started: where its DevTools listen, and how to end it. */
export type ChromeLaunch = {
  readonly endpoint: string;
  readonly exited: Promise<void>;
  stop(): void;
};

type Child = {
  readonly pid?: number;
  once(event: 'exit' | 'error', listener: (error?: unknown) => void): unknown;
  kill(): unknown;
};

export type Spawn = (command: string, args: readonly string[], options: { stdio: 'ignore' }) => Child;

export type LaunchOptions = {
  readonly spawn?: Spawn;
  readonly read?: (path: string) => Promise<string | undefined>;
  readonly timeoutMs?: number;
  readonly pollMs?: number;
  /** Frees a profile that a Chrome left running still holds; whether it did. */
  readonly free?: (profileDir: string) => Promise<boolean>;
};

const PORT_FILE = 'DevToolsActivePort';

/** Headless Chrome with its own profile, DevTools on a free port, and nothing that phones home or asks questions. */
export function chromeArgs(profileDir: string): string[] {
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
export function endpointOf(portFile: string | undefined): string | undefined {
  const [port, path] = (portFile ?? '').split(/\r?\n/);
  return port && /^\d+$/.test(port.trim()) && path?.startsWith('/devtools/browser/')
    ? `ws://127.0.0.1:${port.trim()}${path.trim()}`
    : undefined;
}

const readQuietly = (path: string) => readFile(path, 'utf8').catch(() => undefined);

const STOPPED = 'Chrome stopped as it started.';

const wouldNotStart = (error: unknown) =>
  `Chrome would not start: ${error instanceof Error ? error.message : String(error)}`;

/**
 * Starts Chrome and waits until it says, in its profile's port file, where its DevTools listen. A Chrome that stops as it
 * starts usually found its profile held by one the office left running: that one is ended and Chrome starts once more.
 */
export async function launchChrome(
  path: string,
  profileDir: string,
  options: LaunchOptions = {},
): Promise<Result<ChromeLaunch, BrowserFailure>> {
  const first = await attempt(path, profileDir, options);
  const [, failure] = first;
  if (failure?.message !== STOPPED) return first;
  const free = options.free ?? ((dir: string) => freeProfile(dir));
  if (!(await free(profileDir))) {
    return Fail(
      new BrowserFailure(
        `${STOPPED} Another Chrome may hold its profile in ${profileDir}. The user's own Chrome uses a profile of its ` +
          'own, so it is not the cause.',
      ),
    );
  }
  return attempt(path, profileDir, options);
}

async function attempt(
  path: string,
  profileDir: string,
  { spawn = crossSpawn, read = readQuietly, timeoutMs = 15_000, pollMs = 100 }: LaunchOptions,
): Promise<Result<ChromeLaunch, BrowserFailure>> {
  const portFile = join(profileDir, PORT_FILE);
  await mkdir(profileDir, { recursive: true });
  await rm(portFile, { force: true });
  let child: Child;
  try {
    child = spawn(path, chromeArgs(profileDir), { stdio: 'ignore' });
  } catch (error) {
    return Fail(new BrowserFailure(wouldNotStart(error)));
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
  const deadline = Date.now() + timeoutMs;
  while (!ended) {
    const endpoint = endpointOf(await read(portFile));
    if (endpoint) return Ok({ endpoint, exited, stop });
    if (Date.now() >= deadline) {
      stop();
      return Fail(new BrowserFailure('Chrome did not open its DevTools in time.'));
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  return Fail(new BrowserFailure(startError === undefined ? STOPPED : wouldNotStart(startError)));
}
