import { InvalidRuleFailure } from './InvalidRuleFailure';

/** A rule's sentence holds characters that show as nothing or turn text around. */
export class SentenceMarksFailure extends InvalidRuleFailure {
  constructor() {
    super(
      'A rule in your own words may not hold control characters or characters that change the direction of text.',
    );
  }
}
