import { BrowserFailure } from './BrowserFailure';

const MESSAGES = {
  unsent: 'A dialog is open on the page, left to whoever drives this browser to answer.',
  input:
    'Sent, and a dialog then opened on the page, left to whoever drives this browser to answer. Do not send it again.',
  call:
    'A dialog opened on the page, left to whoever drives this browser to answer. What was sent may still happen once ' +
    'it is answered: check before trying again.',
};

/** A dialog is open in a page of a browser the office only follows, so the page does nothing until someone answers. */
export class PageHeldByDialogFailure extends BrowserFailure {
  /** `sent` says what had gone to the page before the dialog opened: an input, another call, or nothing. */
  constructor(
    readonly sent?: 'input' | 'call',
    message: string = MESSAGES[sent ?? 'unsent'],
  ) {
    super(message);
  }
}
