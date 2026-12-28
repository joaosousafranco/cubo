import type { ComponentProps } from 'react';

import { cn } from '../primitives/utils';

/** What an app says it is for, in full: two lines at once, and the rest by scrolling, with a keyboard too. */
export function AppDescription({ className, ...props }: ComponentProps<'p'>) {
  return (
    <p
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the box scrolls, so a keyboard has to reach it to read the rest
      tabIndex={0}
      className={cn(
        'max-h-12 overflow-y-auto text-sm wrap-anywhere text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}
