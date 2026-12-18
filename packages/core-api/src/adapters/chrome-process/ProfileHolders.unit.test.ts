import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { mock } from '@jsfsi-core/ts-crossplatform';

import { NodeProcesses } from '../node-processes/NodeProcesses';
import { ProfileHolders } from './ProfileHolders';

/** Processes by id, each with its command line; ending one asked politely ends it unless it is stubborn. */
function fakeProcesses(
  commands: Record<number, string | undefined>,
  stubborn: readonly number[] = [],
) {
  const running = new Set(Object.keys(commands).map(Number));
  const ended: [number, boolean][] = [];
  const processes = mock<NodeProcesses>({
    alive: (pid: number) => running.has(pid),
    end: (pid: number, force: boolean) => {
      ended.push([pid, force]);
      if (force || !stubborn.includes(pid)) running.delete(pid);
    },
    commandOf: async (pid: number) => commands[pid],
  });
  return { processes, ended };
}

/** Holders whose pid file and lock read as the test says, and that wait only a little. */
function holdersWith(
  processes: NodeProcesses,
  { read, readLink }: { read?: string | undefined; readLink?: string | undefined } = {},
): ProfileHolders {
  class QuickHolders extends ProfileHolders {
    protected override readonly settleMs = 10;
    protected override readonly pollMs = 2;

    protected override read(path: string): Promise<string | undefined> {
      return read === undefined ? super.read(path) : Promise.resolve(read);
    }

    protected override async readLink(): Promise<string | undefined> {
      return readLink;
    }
  }
  return new QuickHolders(processes);
}

describe('ProfileHolders', () => {
  let profile: string;

  beforeEach(() => {
    profile = mkdtempSync(join(tmpdir(), 'xpo-holders-'));
  });

  afterEach(() => {
    rmSync(profile, { recursive: true, force: true });
  });

  describe('happy path', () => {
    it.each([
      [undefined, undefined],
      ['laptop', undefined],
      ['laptop-1234', 1234],
      ['my-host-77', 77],
    ])('reads the process a profile lock names from %j', (link, pid) => {
      // Act
      const holder = new ProfileHolders(mock<NodeProcesses>()).lockHolderOf(link);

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
      const freed = await holdersWith(processes, { readLink: 'laptop-22' }).free(profile);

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

    it('frees a profile nothing holds with the computer’s own processes and files', async () => {
      // Act
      const freed = await new ProfileHolders(new NodeProcesses()).free(profile);

      // Assert
      expect(freed).toBe(false);
    });
  });

  describe('error handling', () => {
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
        await holdersWith(processes, { readLink: 'laptop-22' }).free(profile),
        await holdersWith(processes, { readLink: `laptop-${process.pid}` }).free(profile),
        await holdersWith(processes, { read: 'nonsense' }).free(profile),
        await holdersWith(processes, { read: '99' }).free(profile),
      ];

      // Assert
      expect({ freed, ended }).toEqual({ freed: [false, false, false, false], ended: [] });
    });
  });
});
