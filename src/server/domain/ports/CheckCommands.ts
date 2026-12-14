import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { CheckFailure } from '../models/task/failures/CheckFailure';

/** Runs a repeat's check: a shell command in the task's folder, whose output says whether anything changed. */
export type CheckCommands = {
  /** What the command printed, trimmed; a failure when it could not run, exited with an error or took too long. */
  run(command: string, cwd: string, timeoutMs: number): Promise<Result<string, CheckFailure>>;
};
