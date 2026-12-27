import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why a program the office ran for a tool could not give an answer. */
export type ProgramFailureReason = 'not-allowed' | 'could-not-start' | 'timeout' | 'still-running';

/** A program did not run, or took too long; never what it printed. */
export class ProgramFailure extends Failure {
  constructor(
    public readonly reason: ProgramFailureReason,
    public readonly program: string,
  ) {
    super();
  }
}
