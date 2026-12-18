import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import { BrowserFailure } from '../../domain/models/BrowserFailure';
import { NodeProcesses } from '../node-processes/NodeProcesses';
import { type ChromeChild, ChromeProcess } from './ChromeProcess';
import { ProfileHolders } from './ProfileHolders';

type FakeChild = { exit: () => void; killed: number };

type Starts = {
  readonly calls: string[];
  readonly onStart: (child: FakeChild, args: readonly string[], call: number) => void;
  readonly pid?: number;
};

type Setup = {
  readonly starts?: Starts;
  readonly throws?: unknown;
  readonly read?: () => Promise<string | undefined>;
  readonly timeoutMs?: number;
  readonly holders?: ProfileHolders;
};

/** A ChromeProcess whose Chrome program behaves as the test scripts it, and that waits only a little. */
function chromeWith({ starts, throws, read, timeoutMs = 15_000, holders }: Setup): ChromeProcess {
  class ScriptedChrome extends ChromeProcess {
    protected override readonly timeoutMs = timeoutMs;
    protected override readonly pollMs = 5;

    protected override spawn(command: string, args: readonly string[]): ChromeChild {
      if (throws !== undefined || !starts) throw throws;
      starts.calls.push(command);
      const call = starts.calls.length;
      let exitListener: (() => void) | undefined;
      const child: FakeChild = { exit: () => exitListener?.(), killed: 0 };
      queueMicrotask(() => starts.onStart(child, args, call));
      return {
        ...(starts.pid ? { pid: starts.pid } : {}),
        once: (event: 'exit' | 'error', listener: () => void) => {
          if (event === 'exit') exitListener = listener;
        },
        kill: () => {
          child.killed += 1;
        },
      };
    }

    protected override read(path: string): Promise<string | undefined> {
      return read ? read() : super.read(path);
    }
  }
  return new ScriptedChrome(holders ?? new ProfileHolders(new NodeProcesses()));
}

const starting = (onStart: Starts['onStart'], pid?: number): Starts => ({
  calls: [],
  onStart,
  ...(pid ? { pid } : {}),
});

const profileOf = (args: readonly string[]) =>
  String(args.find((arg) => arg.startsWith('--user-data-dir='))).slice('--user-data-dir='.length);

describe('ChromeProcess', () => {
  let profile: string;

  beforeEach(() => {
    profile = join(mkdtempSync(join(tmpdir(), 'xpo-chrome-')), 'profile');
  });

  afterEach(() => {
    rmSync(join(profile, '..'), { recursive: true, force: true });
  });

  describe('happy path', () => {
    it('starts headless with its own profile and a free DevTools port', () => {
      // Act
      const args = chromeWith({}).args('/data/browsers/floor-1');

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
      const found = chromeWith({}).endpointOf(file);

      // Assert
      expect(found).toBe(endpoint);
    });

    it('waits for the port file and then says where Chrome listens', async () => {
      // Arrange
      const starts = starting((_child, args) => {
        setTimeout(
          () =>
            writeFileSync(
              join(profileOf(args), 'DevToolsActivePort'),
              '4100\n/devtools/browser/abc',
            ),
          15,
        );
      });

      // Act
      const [chrome] = await chromeWith({ starts }).launch('/usr/bin/google-chrome', profile);

      // Assert
      expect([chrome?.endpoint, starts.calls]).toEqual([
        'ws://127.0.0.1:4100/devtools/browser/abc',
        ['/usr/bin/google-chrome'],
      ]);
    });

    it('stops Chrome only while it runs', async () => {
      // Arrange
      let started: FakeChild | undefined;
      const starts = starting((child) => {
        started = child;
      });
      const read = async () => '4100\n/devtools/browser/abc';
      const [chrome] = await chromeWith({ starts, read }).launch('chrome', profile);

      // Act
      chrome?.stop();
      started?.exit();
      await chrome?.exited;
      chrome?.stop();

      // Assert
      expect(started?.killed).toBe(1);
    });

    it('ends a Chrome left holding its profile and starts once more, keeping the new one’s process id', async () => {
      // Arrange
      const freed: string[] = [];
      const holders = mock<ProfileHolders>({
        free: async (dir: string) => {
          freed.push(dir);
          return true;
        },
      });
      const starts = starting((child, args, call) => {
        if (call === 1) return child.exit();
        writeFileSync(join(profileOf(args), 'DevToolsActivePort'), '4100\n/devtools/browser/abc');
      }, 4321);

      // Act
      const [chrome] = await chromeWith({ starts, holders }).launch('chrome', profile);

      // Assert
      expect({
        endpoint: chrome?.endpoint,
        freed,
        starts: starts.calls.length,
        pid: readFileSync(join(profile, 'cubo-chrome.pid'), 'utf8'),
      }).toEqual({
        endpoint: 'ws://127.0.0.1:4100/devtools/browser/abc',
        freed: [profile],
        starts: 2,
        pid: '4321',
      });
    });
  });

  describe('error handling', () => {
    it('says when Chrome stops as it starts and nothing it can end holds its profile', async () => {
      // Arrange
      const starts = starting((child) => child.exit());
      const holders = mock<ProfileHolders>({ free: async () => false });

      // Act
      const [, failure] = await chromeWith({ starts, holders }).launch('chrome', profile);

      // Assert
      expect(failure).toEqual(
        new BrowserFailure(
          `Chrome stopped as it started. Another Chrome may hold its profile in ${profile}. The user's own Chrome uses ` +
            'a profile of its own, so it is not the cause.',
        ),
      );
    });

    it('frees the profile with the office’s own means', async () => {
      // Arrange
      const starts = starting((child) => child.exit());

      // Act
      const [, failure] = await chromeWith({ starts }).launch('chrome', profile);

      // Assert
      expect(failure?.message).toContain('Another Chrome may hold its profile');
    });

    it('gives up and stops Chrome when it does not open its DevTools in time', async () => {
      // Arrange
      let started: FakeChild | undefined;
      const starts = starting((child) => {
        started = child;
      });

      // Act
      const [, failure] = await chromeWith({ starts, timeoutMs: 20 }).launch('chrome', profile);

      // Assert
      expect([failure, started?.killed]).toEqual([
        new BrowserFailure('Chrome did not open its DevTools in time.'),
        1,
      ]);
    });

    it.each([
      [new Error('ENOENT'), 'Chrome would not start: ENOENT'],
      ['odd', 'Chrome would not start: odd'],
    ])('says why Chrome would not start', async (thrown, message) => {
      // Act
      const [, failure] = await chromeWith({ throws: thrown }).launch('chrome', profile);

      // Assert
      expect(failure).toEqual(new BrowserFailure(message));
    });

    it('says so when the Chrome program is not there', async () => {
      // Act
      const [, failure] = await new ChromeProcess(mock<ProfileHolders>()).launch(
        join(profile, 'no-chrome'),
        profile,
      );

      // Assert
      expect(failure?.message).toContain('Chrome would not start:');
    });
  });
});
