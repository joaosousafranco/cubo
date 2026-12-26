import { Injectable } from '@nestjs/common';

/** Each text of an event is cut to this many code points. */
export const MAX_TEXT_POINTS = 1000;

/**
 * What never reaches an agent, a log or a history: control characters (but not line breaks and tabs, which encoding keeps on
 * one line), format characters (zero-width, direction, tags, soft hyphen), private-use and unassigned code points, line and
 * paragraph separators, and the variation selectors.
 */
const UNWANTED = /(?![\n\t])[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu;
const SELECTORS = /[\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]/gu;

/** Cleans text that a sender chose: stripped by Unicode category, then cut by code point so a cut never splits a character. */
@Injectable()
export class OutsideText {
  clean(text: string, points = MAX_TEXT_POINTS): string {
    return Array.from(text.replace(UNWANTED, '').replace(SELECTORS, '')).slice(0, points).join('');
  }
}
