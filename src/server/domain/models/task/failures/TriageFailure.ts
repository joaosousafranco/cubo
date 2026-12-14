import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The office could not tell which agent type fits a task given without a person or agent type. */
export class TriageFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
