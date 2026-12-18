/**
 * How a suggested place glows: a still ring and tint, with a soft pulse that stops for readers who ask for less motion
 * (see .suggest-pulse in global.css). Both are drawn inside the place, so a row that clips its overflow cannot cut them.
 */
export const SUGGESTED =
  'suggest-pulse bg-primary/10 text-primary ring-2 ring-inset ring-primary/50';
