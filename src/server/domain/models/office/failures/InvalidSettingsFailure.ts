import { Failure } from '@jsfsi-core/ts-crossplatform';

export class InvalidSettingsFailure extends Failure {
  constructor(public readonly reason: string) {
    super();
  }
}
