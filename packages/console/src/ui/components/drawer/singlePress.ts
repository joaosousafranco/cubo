import type { KeyboardEvent, MouseEvent } from 'react';

/**
 * The handlers of a button that answers a card. It ignores the second click of a double-click, and the repeats of a held
 * key: by then the card may have been answered or replaced.
 */
export const singlePress = (act: () => void) => ({
  onClick: (event: MouseEvent) => {
    if (event.detail <= 1) act();
  },
  onKeyDown: (event: KeyboardEvent) => {
    if (event.repeat) event.preventDefault();
  },
});
