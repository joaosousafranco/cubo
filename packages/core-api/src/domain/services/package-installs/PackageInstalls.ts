import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { InstallFailure, type InstallWhy } from '../../models/InstallFailure';
import type { ProgramFailureReason } from '../../models/ProgramFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type ProgramOutput, ProgramRunner } from '../../ports/ProgramRunner';

/** How long an install may take. */
export const INSTALL_TIMEOUT_MS = 15 * 60 * 1000;

/** How much of the end of each of an install's outputs is kept. */
export const INSTALL_OUTPUT_KEPT = 4000;

/** How a successful run ended: done, or done once the computer restarts. */
export type InstallDone = true | 'restart-pending';

/** The one run that changes the system, as an installer asks for it. */
export type InstallRun = {
  readonly program: string;
  readonly args: readonly string[];
  /** False when it runs with more rights than the office has. */
  readonly canStop: boolean;
  /** Why the run did not finish, for the exit codes by which the program says so; any other one is `exited`. */
  readonly failureCodes?: Readonly<Record<number, InstallWhy>>;
  /** Exit codes other than 0 by which the program says the package is there, or will be after a restart. */
  readonly doneCodes?: readonly number[];
  /** Exit codes by which the program says the package will be there after a restart. */
  readonly restartCodes?: readonly number[];
};

/** Runs the installs the installers have checked, and says how each ended. */
@Injectable()
export class PackageInstalls {
  constructor(private readonly runner: ProgramRunner) {}

  async run(install: InstallRun): Promise<Result<InstallDone, InstallFailure>> {
    const [output, failure] = await this.runner.runInstall(install.program, install.args, {
      timeoutMs: INSTALL_TIMEOUT_MS,
      maxBytes: INSTALL_OUTPUT_KEPT,
      canStop: install.canStop,
    });
    if (failure) {
      const ended = failure.ended?.then((end) => this.outcomeOf(install, end));
      return Fail(this.failureOf(failure.reason, ended));
    }
    return this.outcomeOf(install, output);
  }

  private outcomeOf(
    install: InstallRun,
    output: ProgramOutput,
  ): Result<InstallDone, InstallFailure> {
    if (install.restartCodes?.includes(output.code)) return Ok('restart-pending');
    if (output.code === 0 || install.doneCodes?.includes(output.code)) return Ok(true);
    const why = install.failureCodes?.[output.code] ?? 'exited';
    return Fail(new InstallFailure(why, [output.stdout, output.stderr].filter(Boolean).join('\n')));
  }

  private failureOf(
    reason: ProgramFailureReason,
    ended: Promise<Result<InstallDone, InstallFailure>> | undefined,
  ): InstallFailure {
    if (reason === 'timeout') return new InstallFailure('timed-out');
    if (reason === 'still-running') return new InstallFailure('still-running', '', ended);
    return new InstallFailure('could-not-start');
  }
}
