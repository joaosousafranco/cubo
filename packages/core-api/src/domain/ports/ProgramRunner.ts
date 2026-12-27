import type { Result } from '@jsfsi-core/ts-crossplatform';

import type { ProgramFailure } from '../models/ProgramFailure';

/** How long a program may run and how much of its output the office keeps. */
export type ProgramLimits = { readonly timeoutMs: number; readonly maxBytes: number };

/** What a program printed and how it ended; a program that exits with an error still answers. */
export type ProgramOutput = {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number;
  /** Set when the program printed more than the cap: it was ended, `code` is not its own, and only the first bytes are kept. */
  readonly truncated?: true;
};

/** The limits of a run that changes the system. `maxBytes` is how much of the end of each output is kept. */
export type InstallLimits = ProgramLimits & {
  /**
   * False for a run with more rights than the office has, which it cannot end. At the time limit it is left alone,
   * except that on Linux its own process is asked once to end, which works only while it still waits for the password.
   */
  readonly canStop: boolean;
};

/**
 * Runs programs for the office's tools: no shell, no window, a time limit, a cap on output (what is past it is dropped) and an environment built from
 * an allowlist. A test never reaches a real one: it gives a fake.
 */
export abstract class ProgramRunner {
  /** A tool at its full path, with the office's `PATH` for the helpers it needs. */
  abstract runTool(
    path: string,
    args: readonly string[],
    limits: ProgramLimits,
  ): Promise<Result<ProgramOutput, ProgramFailure>>;

  /**
   * A package manager or a system helper, only from its fixed place on this system (never from the `PATH`) and with the
   * system's own `PATH`. A program that is not on the table, or not there, is `not-allowed`.
   */
  abstract runSystem(
    program: string,
    args: readonly string[],
    limits: ProgramLimits,
  ): Promise<Result<ProgramOutput, ProgramFailure>>;

  /**
   * As `runSystem`, for the one run that changes the system: stdin is closed, so it cannot wait for an answer, and only
   * the end of what it prints is kept, however much that is. At the time limit a run with `canStop` is killed
   * (`timeout`); any other one goes on by itself (`still-running`), unless asking it to end, as above, did end it.
   */
  abstract runInstall(
    program: string,
    args: readonly string[],
    limits: InstallLimits,
  ): Promise<Result<ProgramOutput, ProgramFailure>>;
}
