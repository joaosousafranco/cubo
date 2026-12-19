import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The floor director's desk stays open for as long as they are hired: nobody closes, stops or drops it by hand. */
export class DeskTaskFailure extends Failure {
  constructor(public readonly taskId: string) {
    super();
  }
}
