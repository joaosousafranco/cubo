import { Failure } from '@jsfsi-core/ts-crossplatform';

/** No terminal tab with that id: it was closed, or the office restarted. */
export class TerminalNotFoundFailure extends Failure {
  constructor(public readonly tabId: string) {
    super();
  }
}
