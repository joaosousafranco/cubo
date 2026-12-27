import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The office could not get an answer to one of its own questions (which agent type fits, a task's short name). */
export class OracleFailure extends Failure {
  constructor(
    public readonly message: string,
    /** It was stopped before the model answered; set only on a measured question. */
    public readonly stopped?: 'timeout' | 'cancelled',
  ) {
    super();
  }
}
