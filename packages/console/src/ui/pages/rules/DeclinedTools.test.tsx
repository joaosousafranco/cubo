import { screen } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot, aToolProposal } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { DeclinedTools } from './DeclinedTools';

describe('DeclinedTools', () => {
  it('lists each declined tool and allows proposals of it again on its floor', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    const declined = [aToolProposal({ state: 'declined', tool: 'jq', floorId: 'floor-7' })];
    const { user } = renderWithOffice(<DeclinedTools declined={declined} />, {
      client,
      snapshot: aSnapshot({ toolProposals: declined }),
    });

    // Act
    await user.click(screen.getByRole('button', { name: 'Allow proposals of jq again' }));

    // Assert
    expect(screen.getByText('jq')).toBeInTheDocument();
    expect(client.commands.map((command) => [command.name, command.input])).toEqual([
      ['tools.allowAgain', { floorId: 'floor-7', tool: 'jq' }],
    ]);
  });
});
