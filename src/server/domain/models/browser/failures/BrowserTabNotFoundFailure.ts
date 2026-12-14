import { Failure } from '@jsfsi-core/ts-crossplatform';

/** No browser tab with that id: it was closed, or the office restarted. */
export class BrowserTabNotFoundFailure extends Failure {
  constructor(public readonly tabId: string) {
    super();
  }
}
