import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why a zip file, or one of its entries, could not be read. */
export type ZipProblem = 'not-a-zip' | 'damaged' | 'unsupported' | 'missing';

/** A zip file the reader could not open, or an entry it could not read. */
export class ZipFailure extends Failure {
  constructor(public readonly reason: ZipProblem) {
    super();
  }
}
