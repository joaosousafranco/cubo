import { spawn } from 'node:child_process';

import { NodeProcesses } from './NodeProcesses';

/** A process id no computer hands out. */
const GONE = 2 ** 22 + 7;

/** The processes of a given system, whose files and programs answer as the test says. */
function processesOn(
  platform: NodeJS.Platform,
  cmdline: string | undefined,
  runs: string[][],
): NodeProcesses {
  class SomeComputer extends NodeProcesses {
    protected override readonly platform = platform;

    protected override async read(path: string): Promise<string | undefined> {
      return path === '/proc/7/cmdline' ? cmdline : undefined;
    }

    protected override async run(
      command: string,
      args: readonly string[],
    ): Promise<string | undefined> {
      runs.push([command, ...args]);
      return 'out';
    }
  }
  return new SomeComputer();
}

describe('NodeProcesses', () => {
  describe('happy path', () => {
    it('knows a running process from one that is gone', () => {
      // Act
      const alive = [new NodeProcesses().alive(process.pid), new NodeProcesses().alive(GONE)];

      // Assert
      expect(alive).toEqual([true, false]);
    });

    it('asks a process to end, and ends nothing when the process went meanwhile', async () => {
      // Arrange
      const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
      const exited = new Promise((resolve) => child.once('exit', resolve));
      const processes = new NodeProcesses();

      // Act
      processes.end(child.pid!, false);
      const end = () => processes.end(GONE, true);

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
        [
          'powershell.exe',
          '-NoProfile',
          '-Command',
          '(Get-CimInstance Win32_Process -Filter "ProcessId=7").CommandLine',
        ],
        'out',
      ],
    ] as const)('reads a process’s command line on %s', async (platform, file, ran, command) => {
      // Arrange
      const runs: string[][] = [];
      const processes = processesOn(platform, file, runs);

      // Act
      const read = await processes.commandOf(7);

      // Assert
      expect({ read, runs }).toEqual({ read: command, runs: ran.length > 0 ? [ran] : [] });
    });

    it('reads command lines with the computer’s own tools by default', async () => {
      // Arrange
      class Mac extends NodeProcesses {
        protected override readonly platform = 'darwin';
      }
      class Linux extends NodeProcesses {
        protected override readonly platform = 'linux';
      }

      // Act
      const own = await new NodeProcesses().commandOf(process.pid);
      const missing = [await new Mac().commandOf(GONE), await new Linux().commandOf(GONE)];

      // Assert
      expect({ own: own?.includes('node'), missing }).toEqual({
        own: true,
        missing: [undefined, undefined],
      });
    });

    it('reads what a program prints, and nothing when the program cannot run', async () => {
      // Arrange
      class Runs extends NodeProcesses {
        override run(command: string, args: readonly string[]): Promise<string | undefined> {
          return super.run(command, args);
        }
      }
      const processes = new Runs();

      // Act
      const printed = await processes.run(process.execPath, ['-p', '"out"']);
      const failed = await processes.run(process.execPath, ['-e', 'process.exit(1)']);

      // Assert
      expect({ printed: printed?.trim(), failed }).toEqual({ printed: 'out', failed: undefined });
    });
  });
});
