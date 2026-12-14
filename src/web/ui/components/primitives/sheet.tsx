import { XIcon } from 'lucide-react';
import { Dialog as SheetPrimitive } from 'radix-ui';
import type * as React from 'react';
import { useTranslation } from 'react-i18next';

import { useSurfaceLook } from './surface-look';
import { cn } from './utils';

export const Sheet = SheetPrimitive.Root;

export function SheetContent({
  className,
  children,
  side = 'right',
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & { side?: 'left' | 'right' }) {
  const { t } = useTranslation();
  const look = useSurfaceLook();
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay
        data-look={look}
        className="fixed inset-0 z-40 bg-black/20 data-[state=open]:animate-in data-[state=open]:fade-in-0"
      />
      <SheetPrimitive.Content
        data-look={look}
        data-slot="sheet-content"
        className={cn(
          'fixed inset-y-0 z-40 flex h-full w-full flex-col overscroll-contain bg-background shadow-2xl data-[state=open]:animate-in',
          side === 'right'
            ? 'right-0 border-l sm:max-w-2xl data-[state=open]:slide-in-from-right'
            : 'left-0 max-w-xs border-r data-[state=open]:slide-in-from-left',
          className,
        )}
        {...props}
      >
        {children}
        <SheetPrimitive.Close className="absolute top-4 right-4 rounded-sm opacity-70 transition-opacity hover:opacity-100 [&_svg]:size-4">
          <XIcon />
          <span className="sr-only">{t('app.close')}</span>
        </SheetPrimitive.Close>
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  );
}

export const SheetTitle = SheetPrimitive.Title;
export const SheetDescription = SheetPrimitive.Description;
