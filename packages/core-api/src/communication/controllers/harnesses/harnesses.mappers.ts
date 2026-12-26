import { type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { Harness } from '../../../domain/models/Harness';

/** A harness as a client reads it: its environment by variable name only, never a value. */
export function harnessView({ env, ...harness }: Harness) {
  return { ...harness, envNames: Object.keys(env) };
}

/** A command's answer that is a harness, shown the way the snapshot shows it. */
export function harnessAnswer(result: Result<Harness, Failure>): Result<unknown, Failure> {
  const [harness, failure] = result;
  return failure ? result : Ok(harnessView(harness));
}
