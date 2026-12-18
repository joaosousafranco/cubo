import { render } from '@testing-library/react';

import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './dropdown-menu';
import { HoverCard, HoverCardContent, HoverCardTrigger } from './hover-card';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from './sheet';
import { Tooltip, TooltipProvider } from './tooltip';

describe('surfaces', () => {
  it('open without any floor look on them', () => {
    // Arrange
    const surfaces = (
      <TooltipProvider>
        <Dialog open>
          <DialogContent>
            <DialogTitle>Dialog</DialogTitle>
            <DialogDescription>A dialog</DialogDescription>
          </DialogContent>
        </Dialog>
        <Sheet open>
          <SheetContent>
            <SheetTitle>Sheet</SheetTitle>
            <SheetDescription>A sheet</SheetDescription>
          </SheetContent>
        </Sheet>
        <Popover open>
          <PopoverTrigger>Popover</PopoverTrigger>
          <PopoverContent>A popover</PopoverContent>
        </Popover>
        <HoverCard open>
          <HoverCardTrigger>Card</HoverCardTrigger>
          <HoverCardContent>A hover card</HoverCardContent>
        </HoverCard>
        <DropdownMenu open>
          <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>An item</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip content="A tooltip">
          <button type="button">Tip</button>
        </Tooltip>
      </TooltipProvider>
    );

    // Act
    render(surfaces);

    // Assert
    expect({
      withLook: document.querySelectorAll('[data-look]').length,
      shown: ['Dialog', 'Sheet', 'A popover', 'A hover card', 'An item'].map((text) =>
        document.body.textContent?.includes(text),
      ),
    }).toEqual({ withLook: 0, shown: [true, true, true, true, true] });
  });
});
