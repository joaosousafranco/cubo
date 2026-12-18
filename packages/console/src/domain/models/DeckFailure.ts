import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why a file could not be read as a PowerPoint deck. */
export type DeckProblem = 'unreachable' | 'not-a-zip' | 'damaged' | 'not-a-presentation';

/** A file that could not be read as a PowerPoint deck. */
export class DeckFailure extends Failure {
  constructor(public readonly reason: DeckProblem) {
    super();
  }
}
