import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The floor already has a director: the user unseats them before hiring another. */
export class FloorHasLeadFailure extends Failure {
  constructor(public readonly floorId: string) {
    super();
  }
}
