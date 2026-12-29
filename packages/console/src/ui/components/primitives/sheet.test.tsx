import { act, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { setupUser } from '../../../../test/user';
import { Dialog, DialogContent, DialogTitle } from './dialog';
import { Sheet, SheetContent, SheetTitle } from './sheet';

/** A drawer that opens from a button laid over an open dialog, as a notification’s Open is. */
function DrawerOverDialog() {
  const [dialog, setDialog] = useState(true);
  const [drawer, setDrawer] = useState(false);
  return (
    <>
      <ol data-sonner-toaster style={{ pointerEvents: 'auto' }}>
        <li>
          <button type="button" onClick={() => setDrawer(true)}>
            Open
          </button>
        </li>
      </ol>
      <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>App</DialogTitle>
        </DialogContent>
      </Dialog>
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent aria-describedby={undefined}>
          <SheetTitle>Task</SheetTitle>
        </SheetContent>
      </Sheet>
    </>
  );
}

/** The layer and the surface an element is drawn on: its z class, and that of the overlay before it. */
const layers = (content: HTMLElement) =>
  [content.previousElementSibling, content].map((element) =>
    element?.className.split(' ').filter((name) => name.startsWith('z-')),
  );

describe('SheetContent', () => {
  it('lies over a dialog already open, which Escape then leaves as it was', async () => {
    // Arrange
    const user = setupUser();
    render(<DrawerOverDialog />);
    const dialog = await screen.findByRole('dialog', { name: 'App' });
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    // Act
    await user.click(screen.getByText('Open'));
    const drawer = await screen.findByRole('dialog', { name: 'Task' });
    const drawn = {
      dialog: layers(dialog),
      drawer: layers(drawer),
      after: dialog.compareDocumentPosition(drawer) === Node.DOCUMENT_POSITION_FOLLOWING,
    };
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByText('Task')).toBeNull());
    expect({ ...drawn, left: screen.queryByRole('dialog', { name: 'App' }) !== null }).toEqual({
      dialog: [['z-50'], ['z-50']],
      drawer: [['z-50'], ['z-50']],
      after: true,
      left: true,
    });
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
        <Sheet open onOpenChange={onOpenChange}>
          <SheetContent aria-describedby={undefined} onInteractOutside={onInteractOutside}>
            <SheetTitle>Task</SheetTitle>
          </SheetContent>
        </Sheet>
      </>,
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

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
