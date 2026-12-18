import { Ok } from '@jsfsi-core/ts-crossplatform';
import { screen, within } from '@testing-library/react';

import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aFloor, aSnapshot } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { FolderAgentTypes } from './FolderAgentTypes';

describe('FolderAgentTypes', () => {
  it('lists the agents the floor’s folder defines, read-only', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['agentTypes.folder'] = Ok({
      agentTypes: [
        {
          id: 'reviewer',
          description: 'Reviews a change.',
          model: 'opus',
          instructions: 'Read the diff.',
          path: '.claude/agents/reviewer.md',
        },
        { id: 'tester', description: 'Tests.', instructions: '', path: '.agents/agents/tester.md' },
      ],
    });

    // Act
    renderWithOffice(<FolderAgentTypes floor={aFloor()} />, { client, snapshot: aSnapshot() });

    // Assert
    const section = await screen.findByRole('region', { name: 'In the orders-api folder' });
    const reviewer = within(section).getByRole('generic', { name: 'reviewer' });
    expect({
      sent: client.commands,
      model: within(reviewer).getByText('Model: opus').isConnected,
      told: within(reviewer).getByText('Read the diff.').isConnected,
      testerTold: within(within(section).getByRole('generic', { name: 'tester' })).queryByText(
        'What it is told',
      ),
      paths: within(section)
        .getAllByText(/\.md$/)
        .map((path) => path.textContent),
    }).toEqual({
      sent: [{ name: 'agentTypes.folder', input: { floorId: 'floor-1' } }],
      model: true,
      told: true,
      testerTold: null,
      paths: ['.claude/agents/reviewer.md', '.agents/agents/tester.md'],
    });
  });

  it('shows nothing when the folder defines none, or the answer is not one', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.commandResults['agentTypes.folder'] = Ok({ nonsense: true });

    // Act
    const { container, unmount } = renderWithOffice(<FolderAgentTypes floor={aFloor()} />, {
      client,
      snapshot: aSnapshot(),
    });
    await Promise.resolve();
    unmount();

    // Assert
    expect(container.innerHTML).toBe('');
  });
});
