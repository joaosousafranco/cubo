import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';

import { Injectable } from '@nestjs/common';

/** How long the office waits for a program that describes a process. */
const DESCRIBE_TIMEOUT_MS = 5000;

/** This computer's processes, as much as the office needs of them to free a browser profile. */
@Injectable()
export class NodeProcesses {
  protected readonly platform: NodeJS.Platform = process.platform;

  /** Whether the process runs. */
  alive(pid: number): boolean {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  }

  /** Asks the process to end; forcefully when `force`. */
  end(pid: number, force: boolean): void {
    try {
      process.kill(pid, force ? 'SIGKILL' : 'SIGTERM');
    } catch {
      // It ended meanwhile.
    }
  }

  /** The process's command line, where the computer tells it: /proc on Linux, ps on macOS, CIM on Windows. */
  async commandOf(pid: number): Promise<string | undefined> {
    if (this.platform === 'linux')
      return (await this.read(`/proc/${pid}/cmdline`))?.split('\0').join(' ');
    if (this.platform === 'win32') {
      return this.run('powershell.exe', [
        '-NoProfile',
        '-Command',
        `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`,
      ]);
    }
    return this.run('ps', ['-o', 'command=', '-p', String(pid)]);
  }

  protected read(path: string): Promise<string | undefined> {
    return readFile(path, 'utf8').catch(() => undefined);
  }

  protected run(command: string, args: readonly string[]): Promise<string | undefined> {
    return new Promise((resolve) => {
      execFile(
        command,
        [...args],
        { windowsHide: true, timeout: DESCRIBE_TIMEOUT_MS },
        (error, stdout) => resolve(error ? undefined : stdout),
      );
    });
  }
}
