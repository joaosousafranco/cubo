import { XIcon } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import type * as React from 'react';
import { createContext, useContext, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { cn } from './utils';

export const DialogClose = DialogPrimitive.Close;

type Focusable = HTMLElement | SVGElement;

/** Something the focus can go to: an element in HTML or drawn in SVG, other than the page itself. */
function focusable(element: Element | null | undefined): element is Focusable {
  return (
    (element instanceof HTMLElement || element instanceof SVGElement) && element !== document.body
  );
}

/**
 * Where the focus goes back to when the dialog closes: the first of these still on the page as it closes, so each one
 * after the first is where to go instead when those before it have left.
 */
type Opener = readonly Focusable[];

/** The opener of each open dialog, by the dialog's own element, for a dialog opened from inside it to fall back on. */
const openers = new WeakMap<Element, Opener>();

/**
 * What has the focus as the dialog opens, if anything does, then where to go instead. A menu item leaves with its menu
 * as the dialog opens, so for one the menu's own button, which labels the menu, comes next. Something inside another
 * dialog may leave with that dialog, so after it comes that dialog's own opener, and so on as deep as dialogs were
 * opened from dialogs. The command palette is a dialog too, so one its choice opened goes back to where the palette
 * would. Last comes the `fallback` the dialog was given, if it is on the page as the dialog opens.
 */
function currentOpener(fallback: Focusable | null | undefined): Opener {
  const last = focusable(fallback) ? [fallback] : [];
  const focused = document.activeElement;
  if (!focusable(focused)) return last;
  const menuButton = focused.closest('[role="menu"]')?.getAttribute('aria-labelledby');
  const menu = menuButton ? document.getElementById(menuButton) : null;
  const outer = focused.closest('[role="dialog"]');
  return [
    focused,
    ...(focusable(menu) ? [menu] : []),
    ...((outer && openers.get(outer)) ?? []),
    ...last,
  ];
}

const OpenerContext = createContext<Opener>([]);

type DialogProps = React.ComponentProps<typeof DialogPrimitive.Root> & {
  /** Where the focus goes back to when nothing the dialog was opened from is on the page any more as it closes. */
  readonly fallbackFocus?: React.RefObject<Focusable | null>;
};

/**
 * The office opens its dialogs from anywhere, with no trigger for the dialog to give the focus back to, so on closing it
 * goes back to what had the focus as it opened. That is read on every opening, while rendering, before the dialog or a
 * field in it takes the focus: some dialogs stay rendered while they close and open again.
 *
 * Because the opener is read while rendering, `open` must flip inside the person's own event (a click, a key, a menu
 * select). A dialog opened from an effect or a server event has no such opener, so it places the focus itself, as
 * `InterruptedTasks` does.
 */
export function Dialog({ open, fallbackFocus, ...props }: DialogProps) {
  const opened = () => currentOpener(fallbackFocus?.current);
  const [opening, setOpening] = useState(() => ({ open, opener: open ? opened() : [] }));
  if (opening.open !== open) setOpening({ open, opener: open ? opened() : opening.opener });
  return (
    <OpenerContext.Provider value={opening.opener}>
      <DialogPrimitive.Root open={open} {...props} />
    </OpenerContext.Provider>
  );
}

/**
 * On closing, the focus goes back to the first of the opener's chain still on the page and able to take it; but not when something else (a
 * field the close showed, say) has taken the focus meanwhile. The dialog has left the page by then, so focus that was
 * in it is already back on the page itself.
 */
function useFocusBack(opener: Opener, onCloseAutoFocus: ((event: Event) => void) | undefined) {
  return (event: Event) => {
    onCloseAutoFocus?.(event);
    if (event.defaultPrevented) return;
    if (focusable(document.activeElement)) return;
    // Something hidden or disabled, or a menu labelled by a heading or a span, ignores focus(): then the next one is
    // tried, and when none takes it the focus is left where Radix puts it, on the dialog's trigger, or on the page body
    // for the office's dialogs, which have none. A label that passes the focus on to something inside it has placed the
    // focus all the same.
    for (const candidate of opener) {
      if (!candidate.isConnected) continue;
      candidate.focus();
      if (candidate.contains(document.activeElement)) {
        event.preventDefault();
        return;
      }
    }
  };
}

export function DialogContent({
  className,
  children,
  onCloseAutoFocus,
  onInteractOutside,
  ref,
  ...props
}: Omit<React.ComponentProps<typeof DialogPrimitive.Content>, 'ref'> & {
  readonly ref?: React.RefObject<HTMLDivElement | null>;
}) {
  const { t } = useTranslation();
  const opener = useContext(OpenerContext);
  const focusBack = useFocusBack(opener, onCloseAutoFocus);
  // Kept by the dialog's element, which is what a dialog opened from inside this one finds around its own opener.
  const keepOpener = (element: HTMLDivElement | null) => {
    if (element) openers.set(element, opener);
    if (ref) ref.current = element;
  };
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          'fixed top-1/2 left-1/2 z-50 grid max-h-[90dvh] w-full max-w-[calc(100%-2rem)] overscroll-contain -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-xl border bg-background p-4 sm:p-6 shadow-xl sm:max-w-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          className,
        )}
        {...props}
        ref={keepOpener}
        onCloseAutoFocus={focusBack}
        onInteractOutside={(event) => {
          // A notification lies over the dialog, not beside it: using one leaves the dialog open.
          if (event.target instanceof Element && event.target.closest('[data-sonner-toaster]')) {
            event.preventDefault();
          }
          onInteractOutside?.(event);
        }}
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
  return (
    <div
      className={cn('flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}

export function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      className={cn('font-display text-lg font-semibold leading-none', className)}
      {...props}
    />
  );
}

export function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      className={cn('text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}
