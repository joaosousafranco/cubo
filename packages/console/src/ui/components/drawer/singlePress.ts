import type { KeyboardEvent, MouseEvent } from 'react';

/**
 * The handlers of a button that answers a card. It ignores the second click of a double-click, and the repeats of a held
 * key: by then the card may have been answered or replaced.
 */
export const singlePress = (act: (button: HTMLElement) => void) => ({
  onClick: (event: MouseEvent<HTMLElement>) => {
    if (event.detail <= 1) act(event.currentTarget);
  },
  onKeyDown: (event: KeyboardEvent) => {
    if (event.repeat) event.preventDefault();
  },
});
