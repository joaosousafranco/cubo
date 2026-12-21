import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { CheckFailure } from '../models/CheckFailure';
import { CheckCommands } from './CheckCommands';

/** Runs an app's commands: as checks run, but with no limit on what they print, so all of it reaches the app. */
export abstract class AppCommands extends CheckCommands {
  /**
   * What the command printed, trimmed. The `input` a page gave reaches the process only as the env var `CUBO_INPUT`, never
   * in the command's text; without one, the process has no `CUBO_INPUT`, even when the office's own environment has one.
   */
  abstract override run(
    command: string,
    cwd: string,
    timeoutMs: number,
    input?: string,
  ): Promise<Result<string, CheckFailure>>;
}
