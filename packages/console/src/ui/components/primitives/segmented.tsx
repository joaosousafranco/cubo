import { ToggleGroup } from 'radix-ui';
import type * as React from 'react';

import { cn } from './utils';

export function Segmented({ className, ...props }: React.ComponentProps<typeof ToggleGroup.Root>) {
  return (
    <ToggleGroup.Root
      className={cn('inline-flex flex-wrap rounded-lg border bg-muted p-0.5', className)}
      {...props}
    />
  );
}

export function SegmentedItem({
  className,
  ...props
}: React.ComponentProps<typeof ToggleGroup.Item>) {
  return (
    <ToggleGroup.Item
      className={cn(
        "inline-flex h-7 cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-ring items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap pointer-coarse:h-9 text-muted-foreground transition-colors data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-sm dark:data-[state=on]:bg-accent [&_svg:not([class*='size-'])]:size-3.5",
        className,
      )}
      {...props}
    />
  );
}
