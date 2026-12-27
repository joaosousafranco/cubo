import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';

import { InstallFailure } from '../../models/InstallFailure';
import type { ProgramFailureReason } from '../../models/ProgramFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ProgramRunner } from '../../ports/ProgramRunner';

/** How long an install may take. */
export const INSTALL_TIMEOUT_MS = 15 * 60 * 1000;

/** How much of the end of each of an install's outputs is kept. */
export const INSTALL_OUTPUT_KEPT = 4000;

/** The one run that changes the system, as an installer asks for it. */
export type InstallRun = {
  readonly program: string;
  readonly args: readonly string[];
  /** False when it runs with more rights than the office has. */
  readonly canStop: boolean;
  /** The exit codes by which the program says the person refused the system's consent dialog. */
  readonly cancelCodes?: readonly number[];
  /** Exit codes other than 0 by which the program says it installed, with something left to do. */
  readonly doneCodes?: readonly number[];
};

/** Runs the installs the installers have checked, and says how each ended. */
@Injectable()
export class PackageInstalls {
  constructor(private readonly runner: ProgramRunner) {}

  async run(install: InstallRun): Promise<Result<true, InstallFailure>> {
    const [output, failure] = await this.runner.runInstall(install.program, install.args, {
      timeoutMs: INSTALL_TIMEOUT_MS,
      maxBytes: INSTALL_OUTPUT_KEPT,
      canStop: install.canStop,
    });
    if (failure) return Fail(this.failureOf(failure.reason));
    if (output.code === 0 || install.doneCodes?.includes(output.code)) return Ok(true);
    const why = install.cancelCodes?.includes(output.code) ? 'cancelled' : 'exited';
    return Fail(new InstallFailure(why, [output.stdout, output.stderr].filter(Boolean).join('\n')));
  }

  private failureOf(reason: ProgramFailureReason): InstallFailure {
    if (reason === 'timeout') return new InstallFailure('timed-out');
    if (reason === 'still-running') return new InstallFailure('still-running');
    return new InstallFailure('could-not-start');
  }
}
