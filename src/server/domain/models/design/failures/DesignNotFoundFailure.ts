import { Failure } from '@jsfsi-core/ts-crossplatform';

export class DesignNotFoundFailure extends Failure {
  constructor(public readonly designId: string) {
    super();
  }
}
