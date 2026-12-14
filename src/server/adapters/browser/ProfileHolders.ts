import { execFile } from 'node:child_process';
import { readFile, readlink, rm } from 'node:fs/promises';
import { join } from 'node:path';

/** The file the office keeps in a profile: the process id of the Chrome it started on it. */
export const PID_FILE = 'cubo-chrome.pid';

/** Chrome's own lock on a profile, on Linux and macOS: a link to "host-pid". */
const LOCK_FILES = ['SingletonLock', 'SingletonSocket', 'SingletonCookie'] as const;

/** The process id a profile's lock names ("host-1234"). */
export function lockHolderOf(link: string | undefined): number | undefined {
  const pid = /-(\d+)$/.exec(link ?? '')?.[1];
  return pid ? Number(pid) : undefined;
}

/** What the office needs of the computer's processes to free a profile. */
export type Processes = {
  /** Whether the process runs. */
  readonly alive: (pid: number) => boolean;
  /** Asks the process to end; forcefully when `force`. */
  readonly end: (pid: number, force: boolean) => void;
  /** The process's command line, where the computer tells it. */
  readonly commandOf: (pid: number) => Promise<string | undefined>;
};

type Run = (command: string, args: readonly string[]) => Promise<string | undefined>;

export const runQuietly: Run = (command, args) =>
  new Promise((resolve) => {
    execFile(command, [...args], { windowsHide: true, timeout: 5000 }, (error, stdout) =>
      resolve(error ? undefined : stdout),
    );
  });

const readQuietly = (path: string) => readFile(path, 'utf8').catch(() => undefined);

/** How to read a process's command line on each system: /proc on Linux, ps on macOS, CIM on Windows. */
export function commandReader(
  platform: NodeJS.Platform,
  { read = readQuietly, run = runQuietly }: { readonly read?: typeof readQuietly; readonly run?: Run } = {},
): (pid: number) => Promise<string | undefined> {
  if (platform === 'linux') {
    return async (pid) => (await read(`/proc/${pid}/cmdline`))?.split('\0').join(' ');
  }
  if (platform === 'win32') {
    return (pid) =>
      run('powershell.exe', [
        '-NoProfile',
        '-Command',
        `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`,
      ]);
  }
  return (pid) => run('ps', ['-o', 'command=', '-p', String(pid)]);
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function endProcess(pid: number, force: boolean): void {
  try {
    process.kill(pid, force ? 'SIGKILL' : 'SIGTERM');
  } catch {
    // It ended meanwhile.
  }
}

export const NODE_PROCESSES: Processes = {
  alive: isAlive,
  end: endProcess,
  commandOf: commandReader(process.platform),
};

export type FreeOptions = {
  readonly processes?: Processes;
  readonly read?: (path: string) => Promise<string | undefined>;
  readonly readLink?: (path: string) => Promise<string | undefined>;
  readonly settleMs?: number;
  readonly pollMs?: number;
};

const readLinkQuietly = (path: string) => readlink(path).catch(() => undefined);

/**
 * Frees a profile a Chrome left running still holds, as one does when the office stopped abruptly: a Chrome with this very
 * profile on its command line, named by the office's pid file or by Chrome's own lock, is asked to end, then made to.
 * Whatever else holds the pid, or a process the computer does not describe, is left alone. Answers whether it ended one.
 */
export async function freeProfile(
  profileDir: string,
  {
    processes = NODE_PROCESSES,
    read = readQuietly,
    readLink = readLinkQuietly,
    settleMs = 3000,
    pollMs = 100,
  }: FreeOptions = {},
): Promise<boolean> {
  const named = [
    Number((await read(join(profileDir, PID_FILE)))?.trim()),
    lockHolderOf(await readLink(join(profileDir, LOCK_FILES[0]))),
  ];
  const pids = [...new Set(named)].filter(
    (pid): pid is number =>
      pid !== undefined && Number.isInteger(pid) && pid > 0 && pid !== process.pid && processes.alive(pid),
  );
  let ended = false;
  for (const pid of pids) {
    const command = await processes.commandOf(pid);
    if (!command?.includes(`--user-data-dir=${profileDir}`)) continue;
    processes.end(pid, false);
    const deadline = Date.now() + settleMs;
    while (processes.alive(pid) && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, pollMs));
    if (processes.alive(pid)) processes.end(pid, true);
    ended = true;
  }
  if (ended) for (const file of LOCK_FILES) await rm(join(profileDir, file), { force: true });
  return ended;
}
