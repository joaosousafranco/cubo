import { PageHeldByDialogFailure } from './PageHeldByDialogFailure';

/**
 * A followed page gave no answer as it was attached: a dialog open before then holds it so, and so does a page that is
 * only busy. It is left alone as one with a dialog, without being called one.
 */
export class PageSilentFailure extends PageHeldByDialogFailure {
  constructor() {
    super(undefined, 'The page is not answering; a dialog may be open on it.');
  }
}
