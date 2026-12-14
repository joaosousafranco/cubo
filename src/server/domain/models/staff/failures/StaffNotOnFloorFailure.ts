import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Only someone who works on a floor can lead it. */
export class StaffNotOnFloorFailure extends Failure {
  constructor(
    public readonly staffId: string,
    public readonly floorId: string,
  ) {
    super();
  }
}
