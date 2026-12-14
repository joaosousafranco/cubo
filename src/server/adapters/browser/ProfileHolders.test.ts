import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { commandReader, freeProfile, lockHolderOf, NODE_PROCESSES, type Processes, runQuietly } from './ProfileHolders';

/** Processes by id, each with its command line; ending one asked politely ends it unless it is stubborn. */
function fakeProcesses(commands: Record<number, string | undefined>, stubborn: readonly number[] = []) {
  const running = new Set(Object.keys(commands).map(Number));
  const ended: [number, boolean][] = [];
  const processes: Processes = {
    alive: (pid) => running.has(pid),
    end: (pid, force) => {
      ended.push([pid, force]);
      if (force || !stubborn.includes(pid)) running.delete(pid);
    },
    commandOf: async (pid) => commands[pid],
  };
  return { processes, ended };
}

describe('ProfileHolders', () => {
  let profile: string;

  beforeEach(() => {
    profile = mkdtempSync(join(tmpdir(), 'xpo-holders-'));
  });

  afterEach(() => {
    rmSync(profile, { recursive: true, force: true });
  });

  it.each([
    [undefined, undefined],
    ['laptop', undefined],
    ['laptop-1234', 1234],
    ['my-host-77', 77],
  ])('reads the process a profile lock names from %j', (link, pid) => {
    // Act
    const holder = lockHolderOf(link);

    // Assert
    expect(holder).toBe(pid);
  });

  it('ends the Chrome its pid file and lock name when it runs on this profile, and clears the lock', async () => {
    // Arrange
    const own = `chrome --headless=new --user-data-dir=${profile} about:blank`;
    const { processes, ended } = fakeProcesses({ 11: own, 22: own }, [22]);
    writeFileSync(join(profile, 'cubo-chrome.pid'), '11\n');
    writeFileSync(join(profile, 'SingletonSocket'), '');

    // Act
    const freed = await freeProfile(profile, {
      processes,
      readLink: async () => 'laptop-22',
      settleMs: 10,
      pollMs: 2,
    });

    // Assert
    expect({ freed, ended, socket: existsSync(join(profile, 'SingletonSocket')) }).toEqual({
      freed: true,
      ended: [
        [11, false],
        [22, false],
        [22, true],
      ],
      socket: false,
    });
  });

  it('leaves alone a process that is not a Chrome on this profile, one it cannot describe, and the office itself', async () => {
    // Arrange
    const { processes, ended } = fakeProcesses({
      11: 'vim notes.txt',
      22: undefined,
      [process.pid]: `node --user-data-dir=${profile}`,
    });
    writeFileSync(join(profile, 'cubo-chrome.pid'), '11');

    // Act
    const freed = [
      await freeProfile(profile, { processes, readLink: async () => 'laptop-22' }),
      await freeProfile(profile, { processes, readLink: async () => `laptop-${process.pid}` }),
      await freeProfile(profile, { processes, read: async () => 'nonsense', readLink: async () => undefined }),
      await freeProfile(profile, { processes, read: async () => '99', readLink: async () => undefined }),
    ];

    // Assert
    expect({ freed, ended }).toEqual({ freed: [false, false, false, false], ended: [] });
  });

  it('frees a profile nothing holds with the computer’s own processes', async () => {
    // Act
    const freed = await freeProfile(profile);

    // Assert
    expect({ freed, alive: NODE_PROCESSES.alive(process.pid), gone: NODE_PROCESSES.alive(2 ** 22 + 7) }).toEqual({
      freed: false,
      alive: true,
      gone: false,
    });
  });

  it('asks a process to end, and ends nothing when the process went meanwhile', async () => {
    // Arrange
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
    const exited = new Promise((resolve) => child.once('exit', resolve));

    // Act
    NODE_PROCESSES.end(child.pid!, false);
    const end = () => NODE_PROCESSES.end(2 ** 22 + 7, true);

    // Assert
    expect(end).not.toThrow();
    await expect(exited).resolves.not.toBe(0);
  });

  it.each([
    ['linux', 'chrome\0--user-data-dir=/p\0', [], 'chrome --user-data-dir=/p '],
    ['darwin', undefined, ['ps', '-o', 'command=', '-p', '7'], 'out'],
    [
      'win32',
      undefined,
      ['powershell.exe', '-NoProfile', '-Command', '(Get-CimInstance Win32_Process -Filter "ProcessId=7").CommandLine'],
      'out',
    ],
  ] as const)('reads a process’s command line on %s', async (platform, file, ran, command) => {
    // Arrange
    const runs: string[][] = [];
    const reader = commandReader(platform, {
      read: async (path) => (path === '/proc/7/cmdline' ? file : undefined),
      run: async (name, args) => {
        runs.push([name, ...args]);
        return 'out';
      },
    });

    // Act
    const read = await reader(7);

    // Assert
    expect({ read, runs }).toEqual({ read: command, runs: ran.length > 0 ? [ran] : [] });
  });

  it('reads command lines with the computer’s own tools by default', async () => {
    // Act
    const read = await commandReader(process.platform)(process.pid);
    const listed = await runQuietly(process.execPath, ['-e', 'process.stdout.write("node")']);
    const missing = await commandReader('darwin', {})(2 ** 22 + 7);

    // Assert
    expect({ own: read?.includes('node'), listed, missing }).toEqual({
      own: true,
      listed: 'node',
      missing: undefined,
    });
  });
});
