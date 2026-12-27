import { Failure } from '@jsfsi-core/ts-crossplatform';

/**
 * Why an approved install did not finish:
 * - `source-changed`: the package, or one it would bring, does not come from where the plan said;
 * - `would-remove`: the install would remove a package;
 * - `plan-changed`: the stored plan is not one the office builds;
 * - `unchecked`: the manager could not be asked, or its answer not read;
 * - `you-run-it`: the office may not run it here, the person does;
 * - `exited`: the manager ended with an error;
 * - `cancelled`: the person said no to the system's consent dialog;
 * - `timed-out`: it took too long and was ended;
 * - `still-running`: it took too long, has more rights than the office and goes on;
 * - `could-not-start`: it never ran.
 */
export type InstallWhy =
  | 'source-changed'
  | 'would-remove'
  | 'plan-changed'
  | 'unchecked'
  | 'you-run-it'
  | 'exited'
  | 'cancelled'
  | 'timed-out'
  | 'still-running'
  | 'could-not-start';

/** An approved install that did not finish. */
export class InstallFailure extends Failure {
  constructor(
    public readonly why: InstallWhy,
    /** The end of what the manager printed, as it came: clean it before anybody sees it. */
    public readonly output: string = '',
  ) {
    super();
  }
}
