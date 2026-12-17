import { act, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';

import { anAgentType, aSnapshot } from '../../test/fixtures';
import { renderWithOffice } from '../../test/renderWithOffice';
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
});
