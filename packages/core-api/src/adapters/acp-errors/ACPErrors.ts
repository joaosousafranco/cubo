import { Injectable } from '@nestjs/common';

import type { ProcessExit } from '../agent-process/AgentProcess';

const AUTH_REQUIRED = -32000;
const EXIT_GRACE_MS = 500;

/** What an agent's failures mean: a sign-in it asks for, a protocol error, or how its process ended. */
@Injectable()
export class ACPErrors {
  /** How long a lost connection waits for the agent's process to say how it ended. */
  protected readonly graceMs: number = EXIT_GRACE_MS;

  isAuthRequired(error: unknown): boolean {
    return this.isProtocolError(error) && error.code === AUTH_REQUIRED;
  }

  isProtocolError(error: unknown): error is { code: number } {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      typeof error.code === 'number'
    );
  }

  messageOf(error: unknown): string {
    if (
      typeof error === 'object' &&
      error !== null &&
      'message' in error &&
      typeof error.message === 'string'
    ) {
      return error.message;
    }
    return String(error);
  }

  /** A protocol error as it is; any other, explained by how the agent's process ended when it ended meanwhile. */
  async explainFailure(error: unknown, exited: Promise<ProcessExit>): Promise<unknown> {
    if (this.isProtocolError(error)) return error;
    const timeout = new Promise<undefined>((resolve) =>
      setTimeout(() => resolve(undefined), this.graceMs),
    );
    const exit = await Promise.race([exited, timeout]);
    return exit ? new Error(this.describeExit(exit)) : error;
  }

  /** How the agent's process ended, with the end of what it wrote to its error output. */
  describeExit(exit: ProcessExit): string {
    const detail = exit.stderr.trim().split('\n').slice(-5).join('\n');
    const reason = exit.error ?? `The agent stopped (exit code ${exit.code}).`;
    return detail ? `${reason}\n${detail}` : reason;
  }
}
