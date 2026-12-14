import { Failure } from '@jsfsi-core/ts-crossplatform';

export class AppNotFoundFailure extends Failure {
  constructor(public readonly appId: string) {
    super();
  }
}
