import { Failure } from '@jsfsi-core/ts-crossplatform';

export class SkillNotFoundFailure extends Failure {
  constructor(public readonly skillId: string) {
    super();
  }
}
