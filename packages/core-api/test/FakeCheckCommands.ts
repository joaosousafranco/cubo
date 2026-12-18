import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { CheckFailure } from '../src/domain/models/CheckFailure';
import type { CheckCommands } from '../src/domain/ports/CheckCommands';

/** Checks that print what the test says, in turn: a string is the output, `undefined` a check that failed. */
export class FakeCheckCommands implements CheckCommands {
  readonly calls: { readonly command: string; readonly cwd: string; readonly timeoutMs: number }[] =
    [];
  private readonly outputs: (string | undefined)[] = [];
  private holding = false;
  private readonly waiting: (() => void)[] = [];

  prints(...outputs: (string | undefined)[]): void {
    this.outputs.push(...outputs);
  }

  /** Checks wait until `release` is called. */
  hold(): void {
    this.holding = true;
  }

  release(): void {
    this.holding = false;
    for (const resume of this.waiting.splice(0)) resume();
  }

  async run(
    command: string,
    cwd: string,
    timeoutMs: number,
  ): Promise<Result<string, CheckFailure>> {
    this.calls.push({ command, cwd, timeoutMs });
    if (this.holding) await new Promise<void>((resolve) => this.waiting.push(resolve));
    const output = this.outputs.shift();
    return output === undefined ? Fail(new CheckFailure('The check did not succeed.')) : Ok(output);
  }
}
