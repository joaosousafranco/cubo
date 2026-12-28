import { execFile, spawn } from 'node:child_process';
import { lstat, mkdir, stat } from 'node:fs/promises';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeDataFolder } from '../../app/office-data-folder/OfficeDataFolder';
import type {
  ProgramEnvironmentVariables,
  ProgramVariables,
} from '../../domain/models/ProgramEnvironment';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ProgramEnvironment } from '../../domain/models/ProgramEnvironment';
import { ProgramFailure } from '../../domain/models/ProgramFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SystemPrograms } from '../../domain/models/SystemPrograms';
import type {
  InstallLimits,
  ProgramLimits,
  ProgramOutput,
  ProgramRunner,
} from '../../domain/ports/ProgramRunner';

/** How long an ended program's output is waited for when something it left behind still holds the pipes. */
export const INSTALL_DRAIN_MS = 2000;

/** How long a run asked to end, or `taskkill` asked to end it, is given. */
export const INSTALL_STOP_MS = 5000;

const TASKKILL_LIMITS: ProgramLimits = { timeoutMs: INSTALL_STOP_MS, maxBytes: 4096 };

/** A run that changes the system: its program, whether it gets a group of its own to be ended with, and where it runs. */
export type InstallLaunch = Pick<Launch, 'file' | 'args' | 'env' | 'cwd'> & {
  readonly detached: boolean;
};

type Stream = { on(event: 'data', listener: (chunk: Buffer) => void): unknown };

/** What the office needs of a started install. */
export type InstallChild = {
  readonly pid?: number | undefined;
  readonly stdout: Stream | null;
  readonly stderr: Stream | null;
  on(event: 'exit' | 'close', listener: (code: number | null) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  kill(signal: NodeJS.Signals): boolean;
};

/** One program to start: the file, its arguments, its limits and the whole of its environment. */
export type Launch = {
  readonly file: string;
  readonly args: readonly string[];
  readonly timeoutMs: number;
  readonly maxBytes: number;
  readonly env: ProgramVariables;
  /** Where it starts: the office's own private folder for tools, never a project's and never a shared one. */
  readonly cwd: string;
};

/** How a started program ended, as `execFile` reports it. */
export type Done = (
  error: (Error & { code?: number | string | null; killed?: boolean }) | null,
  stdout: string,
  stderr: string,
) => void;

/**
 * Runs programs with `execFile`: no command interpreter, no window, a time limit, a cap on output and an environment the
 * office builds from an allowlist, never the one it was started with. A system program is started only from its fixed
 * place.
 */
@Injectable()
export class NodeProgramRunner implements ProgramRunner {
  protected readonly platform: NodeJS.Platform = process.platform;
  protected readonly env: ProgramEnvironmentVariables = process.env;
  /** Who the office runs as, where the system says (not on Windows). */
  protected readonly user: number | undefined = process.getuid?.();

  constructor(
    private readonly programs: SystemPrograms,
    private readonly environment: ProgramEnvironment,
    private readonly data: OfficeDataFolder,
  ) {}

  private preparing: Promise<string | undefined> | undefined;

  runTool(
    path: string,
    args: readonly string[],
    limits: ProgramLimits,
  ): Promise<Result<ProgramOutput, ProgramFailure>> {
    return this.start(path, args, limits, this.environment.forTool(this.env, this.platform));
  }

  async runSystem(
    program: string,
    args: readonly string[],
    limits: ProgramLimits,
  ): Promise<Result<ProgramOutput, ProgramFailure>> {
    const place = await this.programs.locate(program, this.platform, this.env, (path) =>
      this.isFile(path),
    );
    if (!place) return Fail(new ProgramFailure('not-allowed', program));
    return this.start(
      place,
      args,
      limits,
      this.environment.forSystemProgram(this.env, this.platform),
    );
  }

  async runInstall(
    program: string,
    args: readonly string[],
    limits: InstallLimits,
  ): Promise<Result<ProgramOutput, ProgramFailure>> {
    const file = await this.programs.locate(program, this.platform, this.env, (path) =>
      this.isFile(path),
    );
    if (!file) return Fail(new ProgramFailure('not-allowed', program));
    const cwd = await this.workFolder();
    if (!cwd) return Fail(new ProgramFailure('could-not-start', file));
    const env = this.environment.forSystemProgram(this.env, this.platform);
    // A group of its own, so it can be ended with all it started, and no terminal of the office's to ask anything on.
    const detached = this.platform !== 'win32';
    return this.follow({ file, args, env, cwd, detached }, limits);
  }

  /** Starts an install and waits for it, keeping the end of what it prints. */
  private follow(
    launch: InstallLaunch,
    limits: InstallLimits,
  ): Promise<Result<ProgramOutput, ProgramFailure>> {
    return new Promise((resolve) => {
      // How the program really ends, for a caller told that it was still running.
      // Set by the promise before it is returned; the listeners that call it come later.
      let end: (output: ProgramOutput) => void;
      const ended = new Promise<ProgramOutput>((done) => {
        end = done;
      });
      const failed = (reason: ProgramFailure['reason']) => {
        const later = reason === 'still-running' ? ended : undefined;
        resolve(Fail(new ProgramFailure(reason, launch.file, later)));
      };
      let child: InstallChild;
      try {
        child = this.spawnInstall(launch);
      } catch {
        failed('could-not-start');
        return;
      }
      const stdout = this.tailOf(child.stdout, limits.maxBytes);
      const stderr = this.tailOf(child.stderr, limits.maxBytes);
      let draining: NodeJS.Timeout | undefined;
      // Once the office is ending it, only whether it ended says how the run went: not a refused signal's error.
      let stopping = false;
      const limit = setTimeout(() => {
        // A run that is not ended keeps its pipes, and they are still read: closing them could break it half way.
        if (!limits.canStop && !this.mayDismiss()) return failed('still-running');
        stopping = true;
        void this.stop(child, limits.canStop).then((ended) =>
          failed(ended ? 'timeout' : 'still-running'),
        );
      }, limits.timeoutMs);
      const settle = () => {
        clearTimeout(limit);
        clearTimeout(draining);
      };
      const answer = (code: number | null) => {
        settle();
        const output = { stdout: stdout(), stderr: stderr(), code: code ?? -1 };
        end(output);
        // A run being ended is answered by `stop`: as timed out, or as still running.
        if (!stopping) resolve(Ok(output));
      };
      child.on('error', () => {
        if (stopping) return;
        settle();
        failed('could-not-start');
      });
      child.on('exit', (code) => {
        // It has ended: the time limit is for the program, not for whatever it left holding the pipes.
        clearTimeout(limit);
        draining = setTimeout(() => answer(code), INSTALL_DRAIN_MS);
      });
      child.on('close', answer);
    });
  }

  /**
   * Reads a stream to its end and keeps its last `maxBytes`. Of a stream that was cut, the first line left is partial and is
   * dropped: hiding secrets works on whole lines.
   */
  private tailOf(stream: Stream | null, maxBytes: number): () => string {
    let tail: Buffer = Buffer.alloc(0);
    let cut = false;
    stream?.on('data', (chunk) => {
      const all = Buffer.concat([tail, chunk]);
      cut ||= all.length > maxBytes;
      tail = all.subarray(-maxBytes);
    });
    return () => (cut ? this.fromNextLine(tail.toString('utf8')) : tail.toString('utf8'));
  }

  private fromNextLine(text: string): string {
    const at = text.search(/[\r\n]/);
    return at === -1 ? '' : text.slice(at + 1);
  }

  /**
   * Whether a run with more rights than the office's may be signalled: on Linux, where `pkexec` is the user's to signal
   * only until the password is given. After that it is root's and the system refuses. An office that is itself root would
   * not be refused, so it signals nothing; a UAC prompt on Windows cannot be ended this way.
   */
  private mayDismiss(): boolean {
    return this.platform === 'linux' && this.user !== 0;
  }

  /**
   * Ends an install and says whether it has ended. Off Windows the signal is SIGTERM, which lets a package manager tidy
   * up, and nothing stronger: one that goes on is still running. A run the office may stop is signalled with its whole
   * group; an elevated one (`withAll` false) only as the one process the office started. Windows has no such signal, so
   * `taskkill` ends the tree, and only its success counts.
   */
  private async stop(child: InstallChild, withAll: boolean): Promise<boolean> {
    if (this.platform === 'win32') {
      return child.pid !== undefined && this.killTree(child.pid);
    }
    const exited = new Promise<void>((done) => {
      child.on('exit', () => done());
    });
    const sent =
      !withAll || child.pid === undefined ? child.kill('SIGTERM') : this.signalGroup(child.pid);
    if (!sent) return false;
    return new Promise((resolve) => {
      const grace = setTimeout(() => resolve(false), INSTALL_STOP_MS);
      void exited.then(() => {
        clearTimeout(grace);
        resolve(true);
      });
    });
  }

  private async killTree(pid: number): Promise<boolean> {
    const file = await this.programs.locate('taskkill', this.platform, this.env, (path) =>
      this.isFile(path),
    );
    if (!file) return false;
    const [output] = await this.start(
      file,
      ['/PID', String(pid), '/T', '/F'],
      TASKKILL_LIMITS,
      this.environment.forSystemProgram(this.env, this.platform),
    );
    return output?.code === 0;
  }

  /** The one place that starts an install: no interpreter, no window and a closed stdin. */
  protected spawnInstall(launch: InstallLaunch): InstallChild {
    return spawn(launch.file, [...launch.args], {
      env: { ...launch.env },
      cwd: launch.cwd,
      detached: launch.detached,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
      windowsHide: true,
    });
  }

  /** Asks every process of a group to end; false when the system refuses. A group already gone has nothing to refuse. */
  protected signalGroup(pid: number): boolean {
    try {
      process.kill(-pid, 'SIGTERM');
      return true;
    } catch (error) {
      return error instanceof Error && 'code' in error && error.code === 'ESRCH';
    }
  }

  /**
   * Starts the program and waits for it. A program that cannot be set up (a NUL in its environment throws at once) is a
   * failure, never a thrown error.
   */
  private async start(
    file: string,
    args: readonly string[],
    limits: ProgramLimits,
    env: ProgramVariables,
  ): Promise<Result<ProgramOutput, ProgramFailure>> {
    const cwd = await this.workFolder();
    if (!cwd) return Fail(new ProgramFailure('could-not-start', file));
    return new Promise((resolve) => {
      const launch: Launch = { file, args, ...limits, env, cwd };
      try {
        this.execute(launch, (error, stdout, stderr) =>
          resolve(this.outcome(file, error, stdout, stderr)),
        );
      } catch {
        resolve(Fail(new ProgramFailure('could-not-start', file)));
      }
    });
  }

  /**
   * The folder every program starts in: `<data>/global/tool-cwd`, owned by the office and readable by nobody else (mode
   * 0700). It is one fixed place, made once and reused, so nothing piles up. When it cannot be made no program is started:
   * the shared temporary folder is never the fallback.
   */
  private workFolder(): Promise<string | undefined> {
    this.preparing ??= this.prepare();
    return this.preparing;
  }

  private async prepare(): Promise<string | undefined> {
    const folder = this.data.globalPath('tool-cwd');
    try {
      await mkdir(folder, { recursive: true, mode: 0o700 });
      // The office never changes access itself: a folder that is a link, is not the office's own or is open to others is
      // refused, not repaired. Windows has no owner or mode bits here; its folders under the user's own profile are theirs.
      const info = await lstat(folder);
      if (!info.isDirectory()) return undefined;
      if (this.platform === 'win32') return folder;
      return info.uid === this.user && (info.mode & 0o077) === 0 ? folder : undefined;
    } catch {
      return undefined;
    }
  }

  private outcome(
    file: string,
    error: Parameters<Done>[0],
    stdout: string,
    stderr: string,
  ): Result<ProgramOutput, ProgramFailure> {
    if (!error) return Ok({ stdout, stderr, code: 0 });
    // Past the cap the program is ended, and Node may mark that kill too: the cap is checked first so it is never read as
    // a timeout. What it printed up to the cap is kept.
    if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      return Ok({ stdout, stderr, code: 0, truncated: true });
    }
    if (error.killed) return Fail(new ProgramFailure('timeout', file));
    // A number is the program's own exit code: it started and answered. Anything else never ran, or was ended by a signal.
    if (typeof error.code === 'number') return Ok({ stdout, stderr, code: error.code });
    return Fail(new ProgramFailure('could-not-start', file));
  }

  /** The one place that starts a process. */
  protected execute(launch: Launch, done: Done): void {
    execFile(
      launch.file,
      [...launch.args],
      {
        timeout: launch.timeoutMs,
        maxBuffer: launch.maxBytes,
        env: { ...launch.env },
        encoding: 'utf8',
        shell: false,
        windowsHide: true,
        cwd: launch.cwd,
      },
      done,
    );
  }

  /** Whether a path is a file, without running it. */
  protected async isFile(path: string): Promise<boolean> {
    try {
      return (await stat(path)).isFile();
    } catch {
      return false;
    }
  }
}
