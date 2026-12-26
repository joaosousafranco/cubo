import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why a program the office ran for a tool could not give an answer. */
export type ProgramFailureReason =
  'not-allowed' | 'could-not-start' | 'timeout' | 'too-much-output';

/** A program did not run, took too long or printed too much; never what it printed. */
export class ProgramFailure extends Failure {
  constructor(
    public readonly reason: ProgramFailureReason,
    public readonly program: string,
  ) {
    super();
  }
}
