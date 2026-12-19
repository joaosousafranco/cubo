import { exec } from 'node:child_process';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { CheckFailure } from '../../domain/models/CheckFailure';
import type { CheckCommands } from '../../domain/ports/CheckCommands';

/** The most a check may print; past it, the check fails. */
export const MAX_CHECK_OUTPUT = 64 * 1024;

/**
 * Runs a check through the system shell: `sh` on Linux and macOS, `cmd` on Windows. It fails past `maxOutput` bytes
 * printed; an app's commands run through `AppCheckCommands`, which has no limit, so all they print reaches the app.
 */
@Injectable()
export class ShellCheckCommands implements CheckCommands {
  protected readonly maxOutput: number = MAX_CHECK_OUTPUT;

  run(command: string, cwd: string, timeoutMs: number): Promise<Result<string, CheckFailure>> {
    return this.execute(command, cwd, timeoutMs);
  }

  /**
   * Runs the command through the shell, with the office's environment or the one given. A process that cannot start (a
   * NUL in its environment throws at once) is a check that failed, never a thrown error.
   */
  protected execute(
    command: string,
    cwd: string,
    timeoutMs: number,
    env?: NodeJS.ProcessEnv,
  ): Promise<Result<string, CheckFailure>> {
    return new Promise((resolve) => {
      try {
        this.exec(command, cwd, timeoutMs, env, resolve);
      } catch (error) {
        const why = String(error).split('\n', 1)[0];
        resolve(Fail(new CheckFailure(`The check did not succeed: it could not start: ${why}.`)));
      }
    });
  }

  private exec(
    command: string,
    cwd: string,
    timeoutMs: number,
    env: NodeJS.ProcessEnv | undefined,
    resolve: (result: Result<string, CheckFailure>) => void,
  ): void {
    exec(
      command,
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: this.maxOutput,
        windowsHide: true,
        encoding: 'utf8',
        ...(env ? { env } : {}),
      },
      (error, stdout, stderr) => {
        if (!error) {
          resolve(Ok(stdout.trim()));
          return;
        }
        const why = error.killed
          ? `it took longer than ${Math.round(timeoutMs / 1000)} seconds`
          : `${error.message.split('\n', 1)[0]}${stderr.trim() ? `: ${stderr.trim().slice(0, 500)}` : ''}`;
        resolve(Fail(new CheckFailure(`The check did not succeed: ${why}.`)));
      },
    );
  }
}
