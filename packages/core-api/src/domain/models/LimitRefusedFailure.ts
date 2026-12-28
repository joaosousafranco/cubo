import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A limit stopped a command: the office refused it without asking anyone. */
export class LimitRefusedFailure extends Failure {
  constructor(public readonly limit: string) {
    super();
  }

  /** What an agent is told: the user was not asked, so it does not blame them. */
  get explanation(): string {
    return `The office refused this, not the user: the limit “${this.limit}” stops it. Do not try to get around it.`;
  }
}
