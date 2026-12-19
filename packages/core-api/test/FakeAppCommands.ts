import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { CheckFailure } from '../src/domain/models/CheckFailure';
import type { AppCommands } from '../src/domain/ports/AppCommands';
import { FakeCheckCommands } from './FakeCheckCommands';

/** An app's commands that print what the test says, in turn, keeping the input each run was given. */
export class FakeAppCommands extends FakeCheckCommands implements AppCommands {
  readonly inputs: (string | undefined)[] = [];

  override run(
    command: string,
    cwd: string,
    timeoutMs: number,
    input?: string,
  ): Promise<Result<string, CheckFailure>> {
    this.inputs.push(input);
    return super.run(command, cwd, timeoutMs);
  }
}
