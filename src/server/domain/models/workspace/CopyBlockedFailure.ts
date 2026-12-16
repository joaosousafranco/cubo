import { Failure } from '@jsfsi-core/ts-crossplatform';

/**
 * Why a task's copy did not go back to its floor: files the floor changed too, files another program holds, or files the
 * person's account may not write.
 */
export type CopyBlock = 'conflicts' | 'locked' | 'refused';

/** Accepting a task's copy wrote nothing: `count` files need a pick in Review, or are held by another program. */
export class CopyBlockedFailure extends Failure {
  constructor(
    public readonly why: CopyBlock,
    public readonly count: number,
  ) {
    super();
  }
}
