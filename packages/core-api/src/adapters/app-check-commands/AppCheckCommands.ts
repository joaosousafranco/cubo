import { APP_INPUT_VARIABLE } from '@cubo/contract/kernel/Apps';
import type { Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import type { CheckFailure } from '../../domain/models/CheckFailure';
import type { AppCommands } from '../../domain/ports/AppCommands';
import { ShellCheckCommands } from '../shell-check-commands/ShellCheckCommands';

/**
 * An app's commands, through the system shell as checks run, with no limit on what they print: all of it reaches the app.
 * The input a page gave goes to the process as `CUBO_INPUT` in its environment, never into the command's text, so the
 * shell never reads it; without one, the process has no `CUBO_INPUT` at all.
 */
@Injectable()
export class AppCheckCommands extends ShellCheckCommands implements AppCommands {
  protected override readonly maxOutput = Number.POSITIVE_INFINITY;

  override run(
    command: string,
    cwd: string,
    timeoutMs: number,
    input?: string,
  ): Promise<Result<string, CheckFailure>> {
    return this.execute(command, cwd, timeoutMs, this.environment(input));
  }

  /** The office's environment without any `CUBO_INPUT` (in any case, for Windows), and with the input when there is one. */
  private environment(input: string | undefined): NodeJS.ProcessEnv {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => name.toUpperCase() !== APP_INPUT_VARIABLE),
    );
    return input === undefined ? env : { ...env, [APP_INPUT_VARIABLE]: input };
  }
}
