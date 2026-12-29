import { Failure } from '@jsfsi-core/ts-crossplatform';

import type { ToolRefusal } from '../office-tool/OfficeTool';

/** Keys or text that did not go to the page as asked. */
export class SendFailure extends Failure {
  constructor(
    /** What the agent is told. */
    readonly why: ToolRefusal,
    /** Why alone, with no advice, to say after what had already been done. */
    readonly cause: string,
    /** Whether the page may have the input. */
    readonly sent: boolean,
  ) {
    super();
  }
}
