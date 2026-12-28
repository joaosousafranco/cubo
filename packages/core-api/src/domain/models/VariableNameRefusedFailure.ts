import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The longest name an environment variable sent with a command may have. */
export const VARIABLE_NAME_MAX = 256;

/** Why the office refused it. It never says the name, which is the harness's text. */
export const VARIABLE_NAME_REFUSAL = `a variable name may not be empty, longer than ${VARIABLE_NAME_MAX} characters, or hold = or a control character`;

/** A command came with a variable name the office does not take: nothing started, and nobody was asked. */
export class VariableNameRefusedFailure extends Failure {
  /** What an agent is told: the user was not asked, so it does not blame them. */
  get explanation(): string {
    return `The office refused this, not the user: ${VARIABLE_NAME_REFUSAL}. Nothing started.`;
  }
}
