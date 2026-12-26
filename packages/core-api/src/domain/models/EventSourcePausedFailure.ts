import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The source is paused for flooding: it takes nothing until the user resumes it. */
export class EventSourcePausedFailure extends Failure {}
