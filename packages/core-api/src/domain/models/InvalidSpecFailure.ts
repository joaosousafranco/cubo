import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why a spec edit cannot be kept. */
export type SpecWhy =
  | 'tooManyCapabilities'
  | 'tooManyRequirements'
  | 'nameMissing'
  | 'nameTooLong'
  | 'taken'
  | 'descriptionTooLong'
  | 'titleMissing'
  | 'titleTooLong'
  | 'statementMissing'
  | 'statementTooLong'
  | 'noScenarios'
  | 'tooManyScenarios'
  | 'whenMissing'
  | 'whenTooLong'
  | 'thenMissing'
  | 'thenTooLong'
  | 'floorGone';

/**
 * A spec edit the floor cannot keep: the field it is about, and why. The message says why to the agent; `why` lets the
 * console say it in the reader's language.
 */
export class InvalidSpecFailure extends Failure {
  constructor(
    public readonly field: string,
    public readonly message: string,
    public readonly why: SpecWhy,
  ) {
    super();
  }
}
