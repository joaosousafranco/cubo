import { HoverCard as HoverCardPrimitive } from 'radix-ui';
import type * as React from 'react';

import { useSurfaceLook } from './surface-look';
import { cn } from './utils';

export const HoverCard = HoverCardPrimitive.Root;
export const HoverCardTrigger = HoverCardPrimitive.Trigger;

export function HoverCardContent({
  className,
  sideOffset = 8,
  ...props
}: React.ComponentProps<typeof HoverCardPrimitive.Content>) {
  return (
    <HoverCardPrimitive.Portal>
      <HoverCardPrimitive.Content
        data-look={useSurfaceLook()}
        sideOffset={sideOffset}
        className={cn('z-50 rounded-md border bg-popover text-popover-foreground shadow-md outline-none', className)}
        {...props}
      />
    </HoverCardPrimitive.Portal>
  );
}
