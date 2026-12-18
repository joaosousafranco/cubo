import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The workshop's agent asks nothing now, or not with that answer. */
export class WorkshopQuestionFailure extends Failure {
  constructor(
    public readonly workshopId: string,
    public readonly optionId: string,
  ) {
    super();
  }
}
