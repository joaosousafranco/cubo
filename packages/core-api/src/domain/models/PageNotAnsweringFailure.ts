import { BrowserFailure } from './BrowserFailure';

/** A page took a call and gave no answer in all the time it had: it may be busy for good. */
export class PageNotAnsweringFailure extends BrowserFailure {
  constructor() {
    super(
      'The page did not answer in time. What was sent may still happen: check before trying again, or close the tab.',
    );
  }
}
