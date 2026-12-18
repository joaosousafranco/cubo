import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The operating system does not let the office open this file of the workspace: the person's account may not read it. */
export class FileNotReadableFailure extends Failure {
  constructor(public readonly path: string) {
    super();
  }
}
