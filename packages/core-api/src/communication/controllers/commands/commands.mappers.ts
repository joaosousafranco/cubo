import type { CommandResult, FailureView } from '@cubo/contract/contract/Commands';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

/** A failure as the client reads it: its name and fields, with a wrapped error turned into its message. */
export function failureView(failure: Failure): FailureView {
  const view: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(failure)) {
    if (key === 'error') view.message = describe(value);
    else view[key] = value;
  }
  return { ...view, name: failure.name };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** A command's outcome in the envelope the client reads: its value (null when it has none), or why it failed. */
export function commandResult(result: Result<unknown, Failure>): CommandResult {
  const [value, failure] = result;
  return failure
    ? { ok: false, failure: failureView(failure) }
    : { ok: true, value: value ?? null };
}

/** The command did it; what it changed reaches the client with the next snapshot. */
export function settled(result: Result<unknown, Failure>): Result<void, Failure> {
  const [, failure] = result;
  return failure ? Fail(failure) : Ok(undefined);
}
