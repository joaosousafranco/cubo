import { Failure } from '@jsfsi-core/ts-crossplatform';

const EXPLANATIONS = {
  denied: 'The user did not allow this command, so it did not start. Do not try to get around it.',
  ruled:
    'A rule of the user’s blocks this command, so it did not start. Do not try to get around it.',
  withdrawn:
    'This command did not start: the task was stopped or its turn ended, or nobody could be asked to allow it.',
  crowded:
    'This command did not start: too many requests of this task already wait for the user. Wait for their answers before asking again.',
} as const;

/**
 * A command a harness asked to start in a mode that asks, or in a task that is ending: the person refused it, the
 * question was withdrawn before anyone answered, or too many already waited. It did not start.
 */
export class CommandNotAllowedFailure extends Failure {
  constructor(public readonly reason: keyof typeof EXPLANATIONS) {
    super();
  }

  /** What the agent is told. */
  get explanation(): string {
    return EXPLANATIONS[this.reason];
  }
}
