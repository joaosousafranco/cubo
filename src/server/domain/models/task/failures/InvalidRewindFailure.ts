import { Failure } from '@jsfsi-core/ts-crossplatform';

/** The task cannot be rewound, or the race attempt kept, as asked; the message says why. */
export class InvalidRewindFailure extends Failure {
  constructor(public readonly message: string) {
    super();
  }
}
