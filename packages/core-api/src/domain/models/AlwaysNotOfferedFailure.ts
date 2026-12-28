import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The card's request is not one “Always” may cover, so no rule is made from it. */
export class AlwaysNotOfferedFailure extends Failure {
  constructor(public readonly taskId: string) {
    super();
  }
}
