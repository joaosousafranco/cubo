import { BrowserFailure } from './BrowserFailure';

/** A dialog is open in a page of a browser the office only follows, so the page does nothing until someone answers. */
export class PageHeldByDialogFailure extends BrowserFailure {
  constructor() {
    super('A dialog is open on the page, left to whoever drives this browser to answer.');
  }
}
