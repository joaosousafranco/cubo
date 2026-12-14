import { Failure } from '@jsfsi-core/ts-crossplatform';

export class InvalidRuleFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
