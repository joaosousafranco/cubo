import { Failure, type Result } from '@jsfsi-core/ts-crossplatform';

/**
 * Why an approved install did not finish:
 * - `source-changed`: the package, or one it would bring, does not come from where the plan said;
 * - `would-remove`: the install would remove a package;
 * - `plan-changed`: the stored plan is not one the office builds;
 * - `unchecked`: the manager could not be asked, or its answer not read;
 * - `you-run-it`: the office may not run it here, the person does;
 * - `exited`: the manager ended with an error;
 * - `other-version`: the package is installed in another version than the approved one;
 * - `cancelled`: the person said no to the system's consent dialog;
 * - `restart-needed`: the system must be restarted before the manager can install it;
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
  | 'other-version'
  | 'cancelled'
  | 'restart-needed'
  | 'timed-out'
  | 'still-running'
  | 'could-not-start';

/** An approved install that did not finish. */
export class InstallFailure extends Failure {
  constructor(
    public readonly why: InstallWhy,
    /** The end of what the manager printed, as it came: clean it before anybody sees it. */
    public readonly output: string = '',
    /**
     * Of a `still-running` install: how it really ended, once it does. Until then the manager may hold its lock, and a
     * consent dialog may still be waiting for an answer.
     */
    public readonly ended?: Promise<Result<true | 'restart-pending', InstallFailure>>,
  ) {
    super();
  }
}
