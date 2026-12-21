import { MAX_APP_INPUT } from './Apps';

/** Why an input may not reach an app's command: too long, or a control character the process environment cannot hold. */
export type AppInputProblem = 'tooLong' | 'control';

const TAB = 9;
const LINE_FEED = 10;
const CARRIAGE_RETURN = 13;
const FIRST_PRINTABLE = 32;
const DEL = 127;

/** The input a page gives an app's command, as the env var `CUBO_INPUT`: what it may hold. */
export class AppInput {
  /**
   * Why the input may not reach a command, or nothing when it may: at most {@link MAX_APP_INPUT} characters, and no control
   * characters (a NUL cannot be in a process's environment) other than tabs and line breaks.
   */
  problem(input: string): AppInputProblem | undefined {
    if (input.length > MAX_APP_INPUT) return 'tooLong';
    return [...input].some((character) => this.isControl(character.charCodeAt(0)))
      ? 'control'
      : undefined;
  }

  private isControl(code: number): boolean {
    if (code === TAB || code === LINE_FEED || code === CARRIAGE_RETURN) return false;
    return code < FIRST_PRINTABLE || code === DEL;
  }
}
