import { Failure } from '@jsfsi-core/ts-crossplatform';

/**
 * A command a harness asked to start in a mode that asks, or in a task that is ending: the person refused it, or the
 * question was withdrawn before anyone answered. It did not start.
 */
export class CommandNotAllowedFailure extends Failure {
  constructor(public readonly reason: 'denied' | 'withdrawn') {
    super();
  }

  /** What the agent is told. */
  get explanation(): string {
    return this.reason === 'denied'
      ? 'The user did not allow this command, so it did not start. Do not try to get around it.'
      : 'This command did not start: the task was stopped or its turn ended, or nobody could be asked to allow it.';
  }
}
