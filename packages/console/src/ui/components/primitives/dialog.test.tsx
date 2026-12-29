import { render, screen, waitFor } from '@testing-library/react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { type ReactElement, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { eventually } from '../../../../test/flush';
import { setupUser } from '../../../../test/user';
import { Dialog, DialogContent, DialogTitle } from './dialog';

/** A dialog opened the way the office opens them: from anywhere, with no trigger. */
function Opener({
  onCloseAutoFocus,
  goneOnOpen = false,
}: {
  onCloseAutoFocus?: (event: Event) => void;
  goneOnOpen?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {!(goneOnOpen && open) && (
        <button type="button" onClick={() => setOpen(true)}>
          open
        </button>
      )}
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent aria-describedby={undefined} onCloseAutoFocus={onCloseAutoFocus}>
            <DialogTitle>Plan</DialogTitle>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

/** A dialog whose content stays rendered while it opens and closes, opened from either of two buttons. */
function AlwaysThere() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        first
      </button>
      <button type="button" onClick={() => setOpen(true)}>
        second
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Plan</DialogTitle>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** A dialog whose closing shows a field that takes the focus at once, the way a message box does. */
function ClosesToAField() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        open
      </button>
      {!open && <input aria-label="message" ref={(field) => field?.focus()} />}
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Plan</DialogTitle>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

/** A dialog open as soon as it shows, that Escape closes. */
function OpenAtOnce() {
  const [open, setOpen] = useState(true);
  return (
    open && (
      <Dialog open onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Plan</DialogTitle>
        </DialogContent>
      </Dialog>
    )
  );
}

/** A dialog open as soon as it shows, with a Radix trigger: Radix's own default gives the focus back to that trigger. */
function OpenAtOnceWithTrigger() {
  const [open, setOpen] = useState(true);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger>trigger</DialogPrimitive.Trigger>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Plan</DialogTitle>
      </DialogContent>
    </Dialog>
  );
}

/** A dialog told a place for the focus to go when what opened it has left, opened by pressing O wherever the focus is. */
function OpensOnKeyWithFallback() {
  const [open, setOpen] = useState(false);
  const fallback = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'o') flushSync(() => setOpen(true));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <>
      <button type="button" ref={fallback}>
        fallback
      </button>
      <Dialog open={open} onOpenChange={setOpen} fallbackFocus={fallback}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Plan</DialogTitle>
        </DialogContent>
      </Dialog>
    </>
  );
}

async function openAndEscape(ui: ReactElement) {
  const user = setupUser();
  render(ui);
  await user.click(screen.getByRole('button', { name: 'open' }));
  await screen.findByRole('dialog', { name: 'Plan' });
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

describe('DialogContent', () => {
  it('gives the focus back to what opened it when it closes', async () => {
    // Arrange
    const ui = <Opener />;

    // Act
    await openAndEscape(ui);

    // Assert
    await eventually(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'open' })),
    );
  });

  it('leaves the focus to a caller that places it itself', async () => {
    // Arrange
    const elsewhere = document.createElement('input');
    document.body.append(elsewhere);
    const placeIt = (event: Event) => {
      event.preventDefault();
      elsewhere.focus();
    };

    // Act
    await openAndEscape(<Opener onCloseAutoFocus={placeIt} />);

    // Assert
    await eventually(() => expect(document.activeElement).toBe(elsewhere));
    elsewhere.remove();
  });

  it('does not reach for what opened it once that has left the page', async () => {
    // Arrange
    const ui = <Opener goneOnOpen />;

    // Act
    await openAndEscape(ui);

    // Assert
    await eventually(() => expect(document.activeElement).toBe(document.body));
  });

  it('gives the focus back to the button that opened it each time, when its content stays rendered', async () => {
    // Arrange
    const user = setupUser();
    render(<AlwaysThere />);
    const backTo = async (name: string) => {
      await user.click(screen.getByRole('button', { name }));
      await screen.findByRole('dialog', { name: 'Plan' });
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      return document.activeElement?.textContent;
    };

    // Act
    const first = await backTo('first');
    const second = await backTo('second');

    // Assert
    expect({ first, second }).toEqual({ first: 'first', second: 'second' });
  });

  it('leaves the focus alone when nothing had it as the dialog opened', async () => {
    // Arrange
    const focusBody = vi.spyOn(document.body, 'focus');
    const user = setupUser();
    render(<OpenAtOnce />);

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(focusBody).not.toHaveBeenCalled();
    focusBody.mockRestore();
  });

  it('gives the focus back to a spot drawn in SVG that opened it', async () => {
    // Arrange
    const user = setupUser();
    const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const spot = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    spot.setAttribute('tabindex', '0');
    drawing.append(spot);
    document.body.append(drawing);
    spot.focus();
    render(<OpenAtOnce />);

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await eventually(() => expect(document.activeElement).toBe(spot));
    drawing.remove();
  });

  it('gives the focus to the menu’s button when the menu item that opened it has gone with its menu', async () => {
    // Arrange
    const user = setupUser();
    const trigger = document.createElement('button');
    trigger.id = 'floor-menu';
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-labelledby', 'floor-menu');
    const item = document.createElement('button');
    menu.append(item);
    document.body.append(trigger, menu);
    item.focus();
    render(<OpenAtOnce />);
    menu.remove();

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await eventually(() => expect(document.activeElement).toBe(trigger));
    trigger.remove();
  });

  it('leaves the focus to Radix when the menu that opened it is labelled by something that cannot take the focus', async () => {
    // Arrange
    const user = setupUser();
    const label = document.createElement('span');
    label.id = 'floor-menu-label';
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-labelledby', 'floor-menu-label');
    const item = document.createElement('button');
    menu.append(item);
    document.body.append(label, menu);
    item.focus();
    render(<OpenAtOnceWithTrigger />);
    menu.remove();

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await eventually(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'trigger' })),
    );
    label.remove();
  });

  it('tries the next place for the focus when the one before it cannot take it', async () => {
    // Arrange
    const user = setupUser();
    const trigger = document.createElement('button');
    trigger.id = 'floor-menu-disabled';
    trigger.disabled = true;
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-labelledby', 'floor-menu-disabled');
    const item = document.createElement('button');
    menu.append(item);
    document.body.append(trigger, menu);
    item.focus();
    render(<OpensOnKeyWithFallback />);
    await user.keyboard('o');
    await screen.findByRole('dialog', { name: 'Plan' });
    menu.remove();

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await eventually(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'fallback' })),
    );
    trigger.remove();
  });

  it('keeps the focus where the menu’s label passed it on, when the label gives it to something inside', async () => {
    // Arrange
    const user = setupUser();
    const label = document.createElement('div');
    label.id = 'floor-menu-wrapper';
    const inner = document.createElement('button');
    label.append(inner);
    label.focus = () => inner.focus();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-labelledby', 'floor-menu-wrapper');
    const item = document.createElement('button');
    menu.append(item);
    document.body.append(label, menu);
    item.focus();
    render(<OpenAtOnceWithTrigger />);
    menu.remove();

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(inner);
    label.remove();
  });

  it('leaves the focus where something else put it as the dialog closed', async () => {
    // Arrange
    const user = setupUser();
    render(<ClosesToAField />);
    await user.click(screen.getByRole('button', { name: 'open' }));
    await screen.findByRole('dialog', { name: 'Plan' });

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'message' }));
  });

  it('stays open, and the click goes no further, when a notification over it is clicked', async () => {
    // Arrange
    const user = setupUser();
    const onOpenChange = vi.fn();
    const onInteractOutside = vi.fn();
    render(
      <>
        {/* The styles give the notifications their clicks back; jsdom reads none. */}
        <ol data-sonner-toaster style={{ pointerEvents: 'auto' }}>
          <li>
            <button type="button">Dismiss</button>
          </li>
        </ol>
        <button type="button" style={{ pointerEvents: 'auto' }}>
          elsewhere
        </button>
        <Dialog open onOpenChange={onOpenChange}>
          <DialogContent aria-describedby={undefined} onInteractOutside={onInteractOutside}>
            <DialogTitle>Plan</DialogTitle>
          </DialogContent>
        </Dialog>
      </>,
    );
    await eventually(() => expect(document.body.style.pointerEvents).toBe('none'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Act
    await user.click(screen.getByText('Dismiss'));
    const onToast = onOpenChange.mock.calls.length;
    await user.click(screen.getByText('elsewhere'));

    // Assert
    expect({
      onToast,
      outside: onOpenChange.mock.calls,
      told: onInteractOutside.mock.calls.length > 0,
    }).toEqual({ onToast: 0, outside: [[false]], told: true });
  });
});
