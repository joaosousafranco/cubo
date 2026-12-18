import { Failure } from '@jsfsi-core/ts-crossplatform';

export class RuleNotFoundFailure extends Failure {
  constructor(public readonly ruleId: string) {
    super();
  }
}
