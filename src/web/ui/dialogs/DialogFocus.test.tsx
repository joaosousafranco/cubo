import { Ok } from '@jsfsi-core/ts-crossplatform';
import { act, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, useRef, useState } from 'react';

import { FakeOfficeClient } from '../../test/FakeOfficeClient';
import { aMockup, anAgentType, aSnapshot, aTask } from '../../test/fixtures';
import { renderWithOffice } from '../../test/renderWithOffice';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../components/primitives/dialog';
import { Dock } from '../dock/Dock';
import { DOCK_KEY } from '../dock/DockState';
import { Dialogs } from './Dialogs';
import { type DialogRequest, useDialogs } from './DialogsContext';

/** Real buttons that open real dialogs, the way pages do. */
function Openers({ requests }: { requests: Record<string, DialogRequest> }) {
  const { openDialog } = useDialogs();
  return (
    <>
      {Object.entries(requests).map(([label, request]) => (
        <button key={label} type="button" onClick={() => openDialog(request)}>
          {label}
        </button>
      ))}
    </>
  );
}

/** Hands the test the office's way to open a dialog, for opening one from outside any button. */
function Handle({ into }: { into: { openDialog: (request: DialogRequest) => void } }) {
  into.openDialog = useDialogs().openDialog;
  return null;
}

/** A button that goes away as soon as it is pressed, as one in a list the dialog's own action empties. */
function OpensAndLeaves({ request }: { request: DialogRequest }) {
  const { openDialog } = useDialogs();
  const [gone, setGone] = useState(false);
  return gone ? null : (
    <button
      type="button"
      onClick={() => {
        openDialog(request);
        setGone(true);
      }}
    >
      leave
    </button>
  );
}

/** One dialog that stays rendered while it is closed, as MockupView's "Try it", opened by either of two buttons. */
function AlwaysMounted() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        first opener
      </button>
      <button type="button" onClick={() => setOpen(true)}>
        second opener
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Always here</DialogTitle>
          <DialogDescription>Stays rendered</DialogDescription>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** A dialog whose own close moves the focus to a field outside it, as a close that shows something to type in. */
function ClosesToAField() {
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        opener
      </button>
      <input aria-label="elsewhere" ref={field} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Moves on</DialogTitle>
          <DialogDescription>Closing sends the focus away</DialogDescription>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setTimeout(() => field.current?.focus(), 0);
            }}
          >
            done
          </button>
        </DialogContent>
      </Dialog>
    </>
  );
}

const requests = {
  'open new task': { kind: 'newTask', floorId: 'floor-1' },
  'open hire': { kind: 'hire', floorId: 'floor-1', departmentId: 'dep-1' },
  'open fire': { kind: 'fire', staffId: 'staff-1' },
  'open close floor': { kind: 'closeFloor', floorId: 'floor-1' },
} satisfies Record<string, DialogRequest>;

const snapshot = aSnapshot({ agentTypes: [anAgentType()] });

const opener = (name: string) => screen.getByRole('button', { name });
const isFocused = (name: string) => () => expect(document.activeElement).toBe(opener(name));

describe('focus when a real dialog closes', () => {
  it.each([
    ['New task', 'open new task', 'Cancel'],
    ['Hire into Engineering', 'open hire', 'Cancel'],
    ['Fire Ada?', 'open fire', 'Cancel'],
    ['Close orders-api?', 'open close floor', 'Cancel'],
  ])('goes back to the button that opened %s when it is cancelled', async (title, openName, cancel) => {
    // Arrange
    const { user } = renderWithOffice(<Openers requests={requests} />, { snapshot });
    await user.click(opener(openName));
    await screen.findByRole('dialog', { name: title });

    // Act
    await user.click(screen.getByRole('button', { name: cancel }));

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(isFocused(openName));
  });

  it.each([
    ['New task', 'open new task'],
    ['Hire into Engineering', 'open hire'],
    ['Fire Ada?', 'open fire'],
  ])('goes back to the button that opened %s when Escape closes it', async (title, openName) => {
    // Arrange
    const { user } = renderWithOffice(<Openers requests={requests} />, { snapshot });
    await user.click(opener(openName));
    await screen.findByRole('dialog', { name: title });

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(isFocused(openName));
  });

  it('goes back to the opener when the delete confirmation is confirmed', async () => {
    // Arrange
    const { user, client } = renderWithOffice(<Openers requests={requests} />, { snapshot });
    await user.click(opener('open fire'));
    await screen.findByRole('dialog', { name: 'Fire Ada?' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Fire' }));

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(client.commands.map((command) => command.name)).toEqual(['staff.fire']);
    await waitFor(isFocused('open fire'));
  });

  it('goes back to the opener when the dialog was opened again after it closed', async () => {
    // Arrange
    const { user } = renderWithOffice(<Openers requests={requests} />, { snapshot });
    await user.click(opener('open hire'));
    await screen.findByRole('dialog', { name: 'Hire into Engineering' });
    await user.keyboard('{Escape}');
    await waitFor(isFocused('open hire'));

    // Act
    await user.click(opener('open fire'));
    await screen.findByRole('dialog', { name: 'Fire Ada?' });
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(isFocused('open fire'));
  });

  it('does not fail, and leaves the focus on the page, when what opened the dialog is gone by the time it closes', async () => {
    // Arrange
    const { user } = renderWithOffice(<OpensAndLeaves request={requests['open fire']} />, { snapshot });
    await user.click(screen.getByRole('button', { name: 'leave' }));
    await screen.findByRole('dialog', { name: 'Fire Ada?' });

    // Act
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(document.body));
  });

  it('leaves the focus on the page, not lost, when one dialog replaces another and the second closes', async () => {
    // Arrange: the office shows one dialog at a time, so a second one swaps the first out.
    const handle: { openDialog: (request: DialogRequest) => void } = { openDialog: () => undefined };
    const { user } = renderWithOffice(
      <>
        <Handle into={handle} />
        <Openers requests={requests} />
      </>,
      { snapshot },
    );
    await user.click(opener('open hire'));
    await screen.findByRole('dialog', { name: 'Hire into Engineering' });

    // Act
    act(() => handle.openDialog(requests['open fire']));
    await screen.findByRole('dialog', { name: 'Fire Ada?' });
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(document.body));
  });

  it('puts the focus in the prompt of New task while open, then back on its opener', async () => {
    // Arrange
    const { user } = renderWithOffice(<Openers requests={requests} />, { snapshot });

    // Act
    await user.click(opener('open new task'));
    const dialog = await screen.findByRole('dialog', { name: 'New task' });
    const promptHadFocus = await waitFor(() => {
      expect(document.activeElement).toBe(within(dialog).getByRole('textbox'));
      return true;
    });
    await user.keyboard('{Escape}');

    // Assert
    expect(promptHadFocus).toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(isFocused('open new task'));
  });

  it('goes back to the opener of New task after it was typed in and cancelled, twice from two openers', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <Openers
        requests={{ 'open new task': requests['open new task'], 'open new task again': requests['open new task'] }}
      />,
      { snapshot },
    );

    // Act
    await user.click(opener('open new task'));
    await user.type(await screen.findByRole('textbox'), 'draft');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(opener('open new task again'));
    await screen.findByRole('dialog', { name: 'New task' });
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(isFocused('open new task again'));
  });
});

describe('focus when a dialog that stays rendered closes', () => {
  it('goes back to each opener in turn when it is opened again from another button', async () => {
    // Arrange
    const { user } = renderWithOffice(<AlwaysMounted />, { dialogs: false });
    await user.click(opener('first opener'));
    await screen.findByRole('dialog', { name: 'Always here' });
    await user.keyboard('{Escape}');
    await waitFor(isFocused('first opener'));

    // Act
    await user.click(opener('second opener'));
    await screen.findByRole('dialog', { name: 'Always here' });
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(isFocused('second opener'));
  });

  it('goes back to the opener it was opened from with the keyboard, then with the pointer', async () => {
    // Arrange
    const { user } = renderWithOffice(<AlwaysMounted />, { dialogs: false });
    opener('first opener').focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('dialog', { name: 'Always here' });
    await user.keyboard('{Escape}');
    await waitFor(isFocused('first opener'));

    // Act
    await user.click(opener('second opener'));
    await screen.findByRole('dialog', { name: 'Always here' });
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(isFocused('second opener'));
  });

  it('does not take the focus back from a field the close moved it to', async () => {
    // Arrange
    const { user } = renderWithOffice(<ClosesToAField />, { dialogs: false });
    await user.click(opener('opener'));
    await screen.findByRole('dialog', { name: 'Moves on' });

    // Act
    await user.click(screen.getByRole('button', { name: 'done' }));

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'elsewhere' })));
  });

  it('gives the focus back to "Try it full size" each time MockupView’s dialog is opened and closed', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['designs.pages'] = Ok([{ key: 'a/s1', html: '<p>Cart A</p>' }]);
    localStorage.setItem(
      DOCK_KEY,
      JSON.stringify({ open: true, pane: 'designs', width: 600, people: [], designs: ['design-1'] }),
    );
    const { user } = renderWithOffice(<Dock />, {
      client,
      snapshot: aSnapshot({ tasks: [aTask()], designs: [aMockup()] }),
      route: '/floors/floor-1',
      path: '/floors/:floorId',
    });
    const tryIt = await screen.findByRole('button', { name: 'Try it full size' });

    // Act
    await user.click(tryIt);
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(tryIt));
    tryIt.focus();
    await user.keyboard('{Enter}');
    await screen.findByRole('dialog');
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(tryIt));
    localStorage.clear();
  });
});

describe('focus in StrictMode', () => {
  it.each([
    ['New task', 'open new task'],
    ['Fire Ada?', 'open fire'],
  ])('goes back to the opener of %s, with rendering done twice', async (title, openName) => {
    // Arrange
    const { user } = renderWithOffice(
      <StrictMode>
        <Openers requests={requests} />
        <Dialogs />
      </StrictMode>,
      { snapshot, dialogs: false },
    );
    await user.click(opener(openName));
    await screen.findByRole('dialog', { name: title });

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(isFocused(openName));
  });

  it('goes back to the opener of a dialog that stays rendered, opened from two buttons', async () => {
    // Arrange
    const { user } = renderWithOffice(
      <StrictMode>
        <AlwaysMounted />
      </StrictMode>,
      { dialogs: false },
    );
    await user.click(opener('first opener'));
    await screen.findByRole('dialog', { name: 'Always here' });
    await user.keyboard('{Escape}');
    await waitFor(isFocused('first opener'));

    // Act
    await user.click(opener('second opener'));
    await screen.findByRole('dialog', { name: 'Always here' });
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(isFocused('second opener'));
  });

  it('leaves the focus on the page when nothing had it as the dialog opened', async () => {
    // Arrange
    const handle: { openDialog: (request: DialogRequest) => void } = { openDialog: () => undefined };
    const { user } = renderWithOffice(
      <StrictMode>
        <Handle into={handle} />
        <Dialogs />
      </StrictMode>,
      { snapshot, dialogs: false },
    );
    act(() => handle.openDialog(requests['open fire']));
    await screen.findByRole('dialog', { name: 'Fire Ada?' });

    // Act
    await user.keyboard('{Escape}');

    // Assert
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(document.body));
  });
});
