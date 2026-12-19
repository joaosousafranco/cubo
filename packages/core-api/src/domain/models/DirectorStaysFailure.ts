import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The floor director stays in the director's office and keeps their type until they are fired. */
export class DirectorStaysFailure extends Failure {
  constructor(public readonly staffId: string) {
    super();
  }
}
