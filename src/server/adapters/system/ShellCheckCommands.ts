import { exec } from 'node:child_process';

import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { CheckFailure } from '../../domain/models/task/failures/CheckFailure';
import type { CheckCommands } from '../../domain/ports/CheckCommands';

/** The most a check may print; past it, the check fails. */
export const MAX_CHECK_OUTPUT = 64 * 1024;

/**
 * Runs a check through the system shell: `sh` on Linux and macOS, `cmd` on Windows. It fails past `maxOutput` bytes
 * printed; an app's commands are given `Infinity`, so all they print reaches the app.
 */
export class ShellCheckCommands implements CheckCommands {
  constructor(private readonly maxOutput = MAX_CHECK_OUTPUT) {}

  run(command: string, cwd: string, timeoutMs: number): Promise<Result<string, CheckFailure>> {
    return new Promise((resolve) => {
      exec(
        command,
        { cwd, timeout: timeoutMs, maxBuffer: this.maxOutput, windowsHide: true, encoding: 'utf8' },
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
    });
  }
}
