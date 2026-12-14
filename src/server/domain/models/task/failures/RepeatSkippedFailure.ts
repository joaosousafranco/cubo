import { Failure } from '@jsfsi-core/ts-crossplatform';

/** No run started: one of the task's runs was already starting, or its check found nothing new. */
export class RepeatSkippedFailure extends Failure {
  constructor(
    public readonly taskId: string,
    public readonly reason: 'busy' | 'quiet' | 'closed',
  ) {
    super();
  }
}
