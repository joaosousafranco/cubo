import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BrowserFailure } from '../../domain/models/browser/failures/BrowserFailure';
import { chromeArgs, endpointOf, launchChrome, type Spawn } from './ChromeProcess';

type FakeChild = { exit: () => void; killed: number };

function fakeSpawn(
  onStart: (child: FakeChild, args: readonly string[], call: number) => void,
  pid?: number,
): Spawn & { calls: string[] } {
  const calls: string[] = [];
  const spawn = (command: string, args: readonly string[]) => {
    calls.push(command);
    const call = calls.length;
    let exitListener: (() => void) | undefined;
    const child: FakeChild = { exit: () => exitListener?.(), killed: 0 };
    queueMicrotask(() => onStart(child, args, call));
    return {
      pid,
      once: (event: 'exit' | 'error', listener: () => void) => {
        if (event === 'exit') exitListener = listener;
      },
      kill: () => {
        child.killed += 1;
      },
    };
  };
  return Object.assign(spawn, { calls });
}

describe('ChromeProcess', () => {
  let profile: string;

  beforeEach(() => {
    profile = join(mkdtempSync(join(tmpdir(), 'xpo-chrome-')), 'profile');
  });

  afterEach(() => {
    rmSync(join(profile, '..'), { recursive: true, force: true });
  });

  it('starts headless with its own profile and a free DevTools port', () => {
    // Act
    const args = chromeArgs('/data/browsers/floor-1');

    // Assert
    expect([args[0], args[1], args[2], args.at(-1)]).toEqual([
      '--headless=new',
      '--remote-debugging-port=0',
      '--user-data-dir=/data/browsers/floor-1',
      'about:blank',
    ]);
  });

  it.each([
    [undefined, undefined],
    ['', undefined],
    ['9222', undefined],
    ['abc\n/devtools/browser/x', undefined],
    ['9222\n/json', undefined],
    ['9222\r\n/devtools/browser/abc\n', 'ws://127.0.0.1:9222/devtools/browser/abc'],
  ])('reads where DevTools listen from %j', (file, endpoint) => {
    // Act
    const found = endpointOf(file);

    // Assert
    expect(found).toBe(endpoint);
  });

  it('waits for the port file and then says where Chrome listens', async () => {
    // Arrange
    const spawn = fakeSpawn((_child, args) => {
      const dir = String(args.find((arg) => arg.startsWith('--user-data-dir='))).slice('--user-data-dir='.length);
      setTimeout(() => writeFileSync(join(dir, 'DevToolsActivePort'), '4100\n/devtools/browser/abc'), 15);
    });

    // Act
    const [chrome] = await launchChrome('/usr/bin/google-chrome', profile, { spawn, pollMs: 5 });

    // Assert
    expect([chrome?.endpoint, spawn.calls]).toEqual([
      'ws://127.0.0.1:4100/devtools/browser/abc',
      ['/usr/bin/google-chrome'],
    ]);
  });

  it('stops Chrome only while it runs', async () => {
    // Arrange
    let started: FakeChild | undefined;
    const spawn = fakeSpawn((child) => {
      started = child;
    });
    const read = async () => '4100\n/devtools/browser/abc';
    const [chrome] = await launchChrome('chrome', profile, { spawn, read });

    // Act
    chrome?.stop();
    started?.exit();
    await chrome?.exited;
    chrome?.stop();

    // Assert
    expect(started?.killed).toBe(1);
  });

  it('says when Chrome stops as it starts and nothing it can end holds its profile', async () => {
    // Arrange
    const spawn = fakeSpawn((child) => child.exit());

    // Act
    const [, failure] = await launchChrome('chrome', profile, { spawn, pollMs: 5, free: async () => false });

    // Assert
    expect(failure).toEqual(
      new BrowserFailure(
        `Chrome stopped as it started. Another Chrome may hold its profile in ${profile}. The user's own Chrome uses a ` +
          'profile of its own, so it is not the cause.',
      ),
    );
  });

  it('ends a Chrome left holding its profile and starts once more, keeping the new one’s process id', async () => {
    // Arrange
    const freed: string[] = [];
    const spawn = fakeSpawn((child, args, call) => {
      if (call === 1) return child.exit();
      const dir = String(args.find((arg) => arg.startsWith('--user-data-dir='))).slice('--user-data-dir='.length);
      writeFileSync(join(dir, 'DevToolsActivePort'), '4100\n/devtools/browser/abc');
    }, 4321);

    // Act
    const [chrome] = await launchChrome('chrome', profile, {
      spawn,
      pollMs: 5,
      free: async (dir) => {
        freed.push(dir);
        return true;
      },
    });

    // Assert
    expect({
      endpoint: chrome?.endpoint,
      freed,
      starts: spawn.calls.length,
      pid: readFileSync(join(profile, 'cubo-chrome.pid'), 'utf8'),
    }).toEqual({ endpoint: 'ws://127.0.0.1:4100/devtools/browser/abc', freed: [profile], starts: 2, pid: '4321' });
  });

  it('frees the profile with the office’s own means by default', async () => {
    // Arrange
    const spawn = fakeSpawn((child) => child.exit());

    // Act
    const [, failure] = await launchChrome('chrome', profile, { spawn, pollMs: 5 });

    // Assert
    expect(failure?.message).toContain('Another Chrome may hold its profile');
  });

  it('gives up and stops Chrome when it does not open its DevTools in time', async () => {
    // Arrange
    let started: FakeChild | undefined;
    const spawn = fakeSpawn((child) => {
      started = child;
    });

    // Act
    const [, failure] = await launchChrome('chrome', profile, { spawn, timeoutMs: 20, pollMs: 5 });

    // Assert
    expect([failure, started?.killed]).toEqual([new BrowserFailure('Chrome did not open its DevTools in time.'), 1]);
  });

  it.each([
    [new Error('ENOENT'), 'Chrome would not start: ENOENT'],
    ['odd', 'Chrome would not start: odd'],
  ])('says why Chrome would not start', async (thrown, message) => {
    // Arrange
    const spawn: Spawn = () => {
      throw thrown;
    };

    // Act
    const [, failure] = await launchChrome('chrome', profile, { spawn });

    // Assert
    expect(failure).toEqual(new BrowserFailure(message));
  });
});
