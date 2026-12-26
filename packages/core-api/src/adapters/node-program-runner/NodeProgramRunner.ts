import { execFile } from 'node:child_process';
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
import type { ProgramLimits, ProgramOutput, ProgramRunner } from '../../domain/ports/ProgramRunner';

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
