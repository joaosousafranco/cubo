import { Failure } from '@jsfsi-core/ts-crossplatform';

export class ConnectorNotFoundFailure extends Failure {
  constructor(public readonly connectorId: string) {
    super();
  }
}
