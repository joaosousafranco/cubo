import { Fail } from '@jsfsi-core/ts-crossplatform';
import { screen, within } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { anAgentTypeProposal } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { ProposedAgentTypeCard } from './ProposedAgentTypeCard';

function renderCard(agentType = anAgentTypeProposal(), client = new FakeOfficeClient()) {
  return {
    ...renderWithOffice(
      <ul>
        <ProposedAgentTypeCard agentType={agentType} />
      </ul>,
      { client },
    ),
    client,
  };
}

const permissions = () =>
  within(screen.getByRole('list', { name: 'What Doc Writer may do' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent);

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

describe('ProposedAgentTypeCard', () => {
  describe('Render', () => {
    it('shows the title, the id, the description and what it may do', () => {
      // Arrange
      const agentType = anAgentTypeProposal({
        tools: ['terminal'],
        skills: ['vat-rules', 'style'],
      });

      // Act
      renderCard(agentType);

      // Assert
      expect({
        title: screen.getByText('Doc Writer').textContent,
        id: screen.getByText('doc-writer').textContent,
        description: screen.getByText('Builds things.').textContent,
        permissions: permissions(),
        skills: screen.getByText('Uses the skills: vat-rules, style').textContent,
      }).toEqual({
        title: 'Doc Writer',
        id: 'doc-writer',
        description: 'Builds things.',
        permissions: [
          'Harness: claude-code',
          'May write files',
          'May run commands',
          'Floor terminal',
        ],
        skills: 'Uses the skills: vat-rules, style',
      });
    });

    it('says what it cannot do, and lists no skills it does not use', () => {
      // Arrange
      const agentType = anAgentTypeProposal({ mayWrite: false, mayRun: false });

      // Act
      renderCard(agentType);

      // Assert
      expect({ permissions: permissions(), skills: screen.queryByText(/Uses the skills/) }).toEqual(
        {
          permissions: ['Harness: claude-code', 'Cannot write files', 'Cannot run commands'],
          skills: null,
        },
      );
    });
  });

  describe('Behavior', () => {
    it('shows its instructions once asked', async () => {
      // Arrange
      const { user } = renderCard();

      // Act
      await user.click(screen.getByRole('button', { name: 'Show the full text' }));

      // Assert
      expect(screen.getByText('Write good code.').textContent).toBe('Write good code.');
    });

    it('keeps the agent type', async () => {
      // Arrange
      const { user, client } = renderCard();

      // Act
      await user.click(screen.getByRole('button', { name: 'Keep Doc Writer' }));

      // Assert
      expect(sent(client)).toEqual([
        ['libraryProposals.keep', { kind: 'agentType', id: 'doc-writer' }],
      ]);
    });

    it('drops the agent type', async () => {
      // Arrange
      const { user, client } = renderCard();

      // Act
      await user.click(screen.getByRole('button', { name: 'Drop Doc Writer' }));

      // Assert
      expect(sent(client)).toEqual([
        ['libraryProposals.drop', { kind: 'agentType', id: 'doc-writer' }],
      ]);
    });
  });

  describe('Error handling', () => {
    it('shows the refusal', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['libraryProposals.drop'] = Fail(
        new OfficeFailure({
          name: 'InvalidAgentTypeFailure',
          reason: 'Someone is still working as Doc Writer.',
        }),
      );
      const { user } = renderCard(anAgentTypeProposal(), client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Drop Doc Writer' }));

      // Assert
      expect((await screen.findByText('Someone is still working as Doc Writer.')).textContent).toBe(
        'Someone is still working as Doc Writer.',
      );
    });
  });
});
