import { XIcon } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type * as React from 'react';
import { createContext, useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurfaceLook } from './surface-look';
import { cn } from './utils';

export const DialogClose = DialogPrimitive.Close;

type Focusable = HTMLElement | SVGElement;

/** Something the focus can go to: an element in HTML or drawn in SVG, other than the page itself. */
function focusable(element: Element | null | undefined): element is Focusable {
  return (element instanceof HTMLElement || element instanceof SVGElement) && element !== document.body;
}

/** Where the focus goes back to when the dialog closes, and where instead when that has left the page. */
type Opener = { readonly element?: Focusable; readonly fallback?: Focusable };

/**
 * What has the focus as the dialog opens, if anything does. A menu item leaves with its menu as the dialog opens, so for
 * one the menu's own button, which labels the menu, is kept to go back to instead.
 */
function currentOpener(): Opener {
  const focused = document.activeElement;
  if (!focusable(focused)) return {};
  const menuButton = focused.closest('[role="menu"]')?.getAttribute('aria-labelledby');
  const fallback = menuButton ? document.getElementById(menuButton) : null;
  return { element: focused, fallback: focusable(fallback) ? fallback : undefined };
}

const OpenerContext = createContext<Opener>({});

/**
 * The office opens its dialogs from anywhere, with no trigger for the dialog to give the focus back to, so on closing it
 * goes back to what had the focus as it opened. That is read on every opening, while rendering, before the dialog or a
 * field in it takes the focus: some dialogs stay rendered while they close and open again.
 *
 * Because the opener is read while rendering, `open` must flip inside the person's own event (a click, a key, a menu
 * select). A dialog opened from an effect or a server event has no such opener, so it places the focus itself, as
 * `InterruptedTasks` does.
 */
export function Dialog({ open, ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
  const [opening, setOpening] = useState(() => ({ open, opener: open ? currentOpener() : {} }));
  if (opening.open !== open) setOpening({ open, opener: open ? currentOpener() : opening.opener });
  return (
    <OpenerContext.Provider value={opening.opener}>
      <DialogPrimitive.Root open={open} {...props} />
    </OpenerContext.Provider>
  );
}

/**
 * On closing, the focus goes back to the opener, or to its fallback when the opener has left the page; but not when
 * something else (a field the close showed, say) has taken the focus meanwhile. The dialog has left the page by then,
 * so focus that was in it is already back on the page itself.
 */
function useFocusBack(onCloseAutoFocus: ((event: Event) => void) | undefined) {
  const { element, fallback } = useContext(OpenerContext);
  return (event: Event) => {
    onCloseAutoFocus?.(event);
    if (event.defaultPrevented) return;
    if (focusable(document.activeElement)) return;
    const target = [element, fallback].find((candidate) => candidate?.isConnected);
    if (!target) return;
    target.focus();
    // A menu may be labelled by a heading or a span, which ignores focus(): then the focus is left where Radix puts it,
    // on the dialog's trigger, or on the page body for the office's dialogs, which have none. A label that passes the
    // focus on to something inside it has placed the focus all the same.
    if (target.contains(document.activeElement)) event.preventDefault();
  };
}

export function DialogContent({
  className,
  children,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content>) {
  const { t } = useTranslation();
  const look = useSurfaceLook();
  const focusBack = useFocusBack(onCloseAutoFocus);
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay
        data-look={look}
        className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0"
      />
      <DialogPrimitive.Content
        data-look={look}
        data-slot="dialog-content"
        className={cn(
          'fixed top-1/2 left-1/2 z-50 grid max-h-[90dvh] w-full max-w-[calc(100%-2rem)] overscroll-contain -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-xl border bg-background p-4 sm:p-6 shadow-xl sm:max-w-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          className,
        )}
        {...props}
        onCloseAutoFocus={focusBack}
      >
        {children}
        <DialogPrimitive.Close className="absolute top-4 right-4 rounded-sm opacity-70 transition-opacity hover:opacity-100 [&_svg]:size-4">
          <XIcon />
          <span className="sr-only">{t('app.close')}</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-1.5', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)} {...props} />;
}

export function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title className={cn('font-display text-lg font-semibold leading-none', className)} {...props} />
  );
}

export function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn('text-sm text-muted-foreground', className)} {...props} />;
}
