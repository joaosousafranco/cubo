import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { CheckFailure } from '../models/CheckFailure';

/** Runs a repeat's check: a shell command in the task's folder, whose output says whether anything changed. */
export abstract class CheckCommands {
  /** What the command printed, trimmed; a failure when it could not run, exited with an error or took too long. */
  abstract run(
    command: string,
    cwd: string,
    timeoutMs: number,
  ): Promise<Result<string, CheckFailure>>;
}
