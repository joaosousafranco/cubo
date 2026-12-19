import { Failure } from '@jsfsi-core/ts-crossplatform';

export class KeptScriptNotFoundFailure extends Failure {
  constructor(public readonly scriptId: string) {
    super();
  }
}
