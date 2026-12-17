import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactElement, useState } from 'react';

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

async function openAndEscape(ui: ReactElement) {
  const user = userEvent.setup();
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
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'open' })));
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
    await waitFor(() => expect(document.activeElement).toBe(elsewhere));
    elsewhere.remove();
  });

  it('does not reach for what opened it once that has left the page', async () => {
    // Arrange
    const ui = <Opener goneOnOpen />;

    // Act
    await openAndEscape(ui);

    // Assert
    await waitFor(() => expect(document.activeElement).toBe(document.body));
  });

  it('gives the focus back to the button that opened it each time, when its content stays rendered', async () => {
    // Arrange
    const user = userEvent.setup();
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
    const user = userEvent.setup();
    render(<OpenAtOnce />);

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(focusBody).not.toHaveBeenCalled();
    focusBody.mockRestore();
  });

  it('opens from something that is not an HTML element and closes without moving the focus there', async () => {
    // Arrange
    const user = userEvent.setup();
    const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    document.body.append(drawing);
    const focused = vi.spyOn(document, 'activeElement', 'get').mockReturnValue(drawing);
    render(<OpenAtOnce />);
    focused.mockRestore();
    const focus = vi.spyOn(drawing, 'focus');

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(focus).not.toHaveBeenCalled();
    drawing.remove();
  });
});
