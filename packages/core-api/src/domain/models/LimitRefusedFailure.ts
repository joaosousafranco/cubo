import type { CommandRefusal } from '@cubo/contract/kernel/CommandRefusal';
import { Failure } from '@jsfsi-core/ts-crossplatform';

/** A limit stopped a command: the office refused it without asking anyone. */
export class LimitRefusedFailure extends Failure {
  constructor(
    public readonly limit: string,
    /** The environment variable whose value it stopped, when that was it; the value is never kept. */
    public readonly variable?: string,
  ) {
    super();
  }

  /** Why, for the console to word to the user. */
  get refusal(): CommandRefusal {
    return { kind: 'limit', limit: this.limit };
  }

  /** What an agent is told: the user was not asked, so it does not blame them. */
  get explanation(): string {
    const what =
      this.variable === undefined ? 'it' : `the value of the environment variable ${this.variable}`;
    return `The office refused this, not the user: the limit “${this.limit}” stops ${what}. Do not try to get around it.`;
  }
}
