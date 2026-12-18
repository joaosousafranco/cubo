import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The floor browser could not do what was asked: Chrome is missing, would not start, or the page refused. */
export class BrowserFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
