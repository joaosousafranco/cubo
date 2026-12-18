import { Failure } from '@jsfsi-core/ts-crossplatform';

export class SkillSourceNotFoundFailure extends Failure {
  constructor(public readonly sourceId: string) {
    super();
  }
}
