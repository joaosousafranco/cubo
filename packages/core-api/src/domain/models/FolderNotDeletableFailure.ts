import { Failure } from '@jsfsi-core/ts-crossplatform';

/**
 * Why the office does not delete a folder: it is the root of a disk or a top-level folder, it is or holds a guarded folder
 * (the user's home, the office's data), it holds another floor's folder, or a link leads to it.
 */
export type NotDeletableWhy = 'top' | 'guarded' | 'floor' | 'link';

/** The folder is not one the office deletes; nothing was closed or deleted. */
export class FolderNotDeletableFailure extends Failure {
  constructor(public readonly why: NotDeletableWhy) {
    super();
  }
}
