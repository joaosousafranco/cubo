import type { VisitorView } from '@cubo/contract/contract/OfficeSnapshot';
import { Ok } from '@jsfsi-core/ts-crossplatform';
import { screen, waitFor, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aHarness, anAgentType, aSnapshot } from '../../../../test/fixtures';
import { locationSpy, renderWithOffice } from '../../../../test/renderWithOffice';
import { EntranceVisitors } from './EntranceVisitors';

const VISITOR: VisitorView = {
  sessionId: 'outside-1',
  floorId: 'floor-1',
  harnessId: 'claude-code',
  title: 'Tidy the cart',
  updatedAt: '2026-12-11T09:00:00.000Z',
  canMoveIn: true,
};

function renderDoor(visitors: readonly VisitorView[], client = new FakeOfficeClient()) {
  const rendered = renderWithOffice(<EntranceVisitors floorId="floor-1" />, {
    client,
    route: '/floors/floor-1',
    snapshot: aSnapshot({
      harnesses: [aHarness(), aHarness({ id: 'other', name: 'Other' })],
      agentTypes: [
        anAgentType(),
        anAgentType({ id: 'reviewer', title: 'Reviewer' }),
        anAgentType({ id: 'once', title: 'Once', temporary: true }),
      ],
      visitors: [...visitors],
    }),
  });
  return { ...rendered, client };
}

describe('EntranceVisitors', () => {
  it('looks at the door when the floor opens, and shows nothing while nobody is there', () => {
    // Act
    const { client } = renderDoor([{ ...VISITOR, floorId: 'floor-2' }]);

    // Assert
    expect({ sent: client.commands, button: screen.queryByRole('button') }).toEqual({
      sent: [{ name: 'visitors.look', input: { floorId: 'floor-1' } }],
      button: null,
    });
  });

  it('shows each visitor read only, moves one in as a type of its harness and opens its task', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['visitors.moveIn'] = Ok({ taskId: 'task-9' });
    const { user } = renderDoor(
      [
        VISITOR,
        { sessionId: 'outside-2', floorId: 'floor-1', harnessId: 'other', canMoveIn: true },
        { sessionId: 'outside-3', floorId: 'floor-1', harnessId: 'gone', canMoveIn: false },
      ],
      client,
    );
    await user.click(screen.getByRole('button', { name: /Visitors/ }));
    const list = screen.getByRole('list', { name: 'At the door' });
    const row = (name: string) => within(list).getByRole('listitem', { name });

    // Act
    const seen = {
      first: row('Tidy the cart').textContent,
      types: within(row('Tidy the cart'))
        .getAllByRole('option')
        .map((option) => option.textContent),
      untitled: within(list)
        .getAllByRole('listitem', { name: 'A session with no title' })
        .map((item) => item.textContent),
    };
    await user.selectOptions(
      within(row('Tidy the cart')).getByRole('combobox', { name: 'Move in as' }),
      'reviewer',
    );
    await user.click(within(row('Tidy the cart')).getByRole('button', { name: 'Move in' }));
    await waitFor(() => expect(locationSpy.current).not.toBe('/floors/floor-1'));

    // Assert
    expect({ ...seen, sent: client.commands.slice(1), url: locationSpy.current }).toEqual({
      first: expect.stringContaining('On Claude Code · last active'),
      types: ['Software Engineer', 'Reviewer'],
      untitled: [
        'A session with no titleOn OtherNo agent type works on Other.',
        'A session with no titleOn goneIts harness cannot pick this session up again.',
      ],
      sent: [
        {
          name: 'visitors.moveIn',
          input: { floorId: 'floor-1', sessionId: 'outside-1', agentTypeId: 'reviewer' },
        },
      ],
      url: '/floors/floor-1/tasks/task-9',
    });
  });

  it('stays at the door when the visitor did not move in, and looks again when asked', async () => {
    // Arrange
    const { user, client } = renderDoor([VISITOR]);
    await user.click(screen.getByRole('button', { name: /Visitors/ }));

    // Act
    await user.click(screen.getByRole('button', { name: 'Move in' }));
    await user.click(screen.getByRole('button', { name: 'Look again' }));

    // Assert
    expect({
      sent: client.commands.map((command) => command.name),
      url: locationSpy.current,
    }).toEqual({
      sent: ['visitors.look', 'visitors.moveIn', 'visitors.look'],
      url: '/floors/floor-1',
    });
  });
});
