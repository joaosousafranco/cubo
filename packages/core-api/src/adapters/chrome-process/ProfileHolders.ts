import { readFile, readlink, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NodeProcesses } from '../node-processes/NodeProcesses';

/** The file the office keeps in a profile: the process id of the Chrome it started on it. */
export const PID_FILE = 'cubo-chrome.pid';

/** Chrome's own lock on a profile, on Linux and macOS: a link to "host-pid". */
const LOCK_FILES = ['SingletonLock', 'SingletonSocket', 'SingletonCookie'] as const;

/** How long a Chrome asked to end gets before it is made to. */
const SETTLE_MS = 3000;

/** How often the office looks whether it ended meanwhile. */
const POLL_MS = 100;

/**
 * Frees a profile a Chrome left running still holds, as one does when the office stopped abruptly: a Chrome with this very
 * profile on its command line, named by the office's pid file or by Chrome's own lock, is asked to end, then made to.
 * Whatever else holds the pid, or a process the computer does not describe, is left alone.
 */
@Injectable()
export class ProfileHolders {
  protected readonly settleMs: number = SETTLE_MS;
  protected readonly pollMs: number = POLL_MS;

  constructor(private readonly processes: NodeProcesses) {}

  /** Whether it ended a Chrome that held the profile. */
  async free(profileDir: string): Promise<boolean> {
    const named = [
      Number((await this.read(join(profileDir, PID_FILE)))?.trim()),
      this.lockHolderOf(await this.readLink(join(profileDir, LOCK_FILES[0]))),
    ];
    const pids = [...new Set(named)].filter(
      (pid): pid is number =>
        pid !== undefined &&
        Number.isInteger(pid) &&
        pid > 0 &&
        pid !== process.pid &&
        this.processes.alive(pid),
    );
    let ended = false;
    for (const pid of pids) {
      const command = await this.processes.commandOf(pid);
      if (!command?.includes(`--user-data-dir=${profileDir}`)) continue;
      this.processes.end(pid, false);
      const deadline = Date.now() + this.settleMs;
      while (this.processes.alive(pid) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, this.pollMs));
      }
      if (this.processes.alive(pid)) this.processes.end(pid, true);
      ended = true;
    }
    if (ended) for (const file of LOCK_FILES) await rm(join(profileDir, file), { force: true });
    return ended;
  }

  /** The process id a profile's lock names ("host-1234"). */
  lockHolderOf(link: string | undefined): number | undefined {
    const pid = /-(\d+)$/.exec(link ?? '')?.[1];
    return pid ? Number(pid) : undefined;
  }

  protected read(path: string): Promise<string | undefined> {
    return readFile(path, 'utf8').catch(() => undefined);
  }

  protected readLink(path: string): Promise<string | undefined> {
    return readlink(path).catch(() => undefined);
  }
}
