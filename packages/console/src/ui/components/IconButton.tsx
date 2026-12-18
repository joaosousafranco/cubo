import type { ComponentProps, ReactNode } from 'react';

import { Button } from './primitives/button';
import { Tooltip } from './primitives/tooltip';

type IconButtonProps = Omit<ComponentProps<typeof Button>, 'aria-label' | 'children'> & {
  /** Its name for screen readers, shown in the tooltip. */
  readonly label: string;
  readonly children: ReactNode;
};

/** A button whose icon says what it does: the label shows as a tooltip on hover or focus. */
export function IconButton({
  label,
  children,
  variant = 'ghost',
  size = 'icon-sm',
  ...props
}: IconButtonProps) {
  return (
    <Tooltip content={label}>
      <Button variant={variant} size={size} aria-label={label} {...props}>
        {children}
      </Button>
    </Tooltip>
  );
}
