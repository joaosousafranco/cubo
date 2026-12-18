import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The shell could not start in a pseudo-terminal. */
export class TerminalFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
