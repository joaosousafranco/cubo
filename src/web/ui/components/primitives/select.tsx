import type * as React from 'react';

import { cn } from './utils';

/**
 * A native select, styled to match: reliable everywhere, including tests and screen readers. It draws its own arrow,
 * as far from the right edge as the text is from the left, and keeps the text clear of it; in forced colours the
 * system draws the arrow again.
 */
export function NativeSelect({ className, ...props }: React.ComponentProps<'select'>) {
  return (
    <select
      data-slot="select"
      className={cn(
        'h-9 w-full appearance-none rounded-md border border-input bg-background bg-(image:--select-chevron) bg-size-[1rem] bg-position-[right_0.75rem_center] bg-no-repeat pr-9 pl-3 text-base md:text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 forced-colors:appearance-auto forced-colors:bg-none forced-colors:pr-3',
        className,
      )}
      {...props}
    />
  );
}
