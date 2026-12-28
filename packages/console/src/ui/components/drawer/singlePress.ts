import type { MouseEvent } from 'react';

/**
 * A button that answers a card ignores the second click of a double-click: by then the card may have been replaced, and
 * the press would answer the next one.
 */
export const singlePress = (act: () => void) => (event: MouseEvent) => {
  if (event.detail <= 1) act();
};
