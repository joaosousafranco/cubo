import { Failure } from '@jsfsi-core/ts-crossplatform';

/** Why a task's copy did not go back to its floor: files the floor changed too, or files another program holds. */
export type CopyBlock = 'conflicts' | 'locked';

/** Accepting a task's copy wrote nothing: `count` files need a pick in Review, or are held by another program. */
export class CopyBlockedFailure extends Failure {
  constructor(
    public readonly why: CopyBlock,
    public readonly count: number,
  ) {
    super();
  }
}
