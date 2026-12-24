import { Fail } from '@jsfsi-core/ts-crossplatform';
import { screen } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSkillProposal } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { ProposedSkillCard } from './ProposedSkillCard';

function renderCard(skill = aSkillProposal(), client = new FakeOfficeClient()) {
  return {
    ...renderWithOffice(
      <ul>
        <ProposedSkillCard skill={skill} />
      </ul>,
      { client },
    ),
    client,
  };
}

const sent = (client: FakeOfficeClient) =>
  client.commands.map((command) => [command.name, command.input]);

describe('ProposedSkillCard', () => {
  describe('Render', () => {
    it('shows the id, the description and the files with their size', () => {
      // Arrange
      const skill = aSkillProposal({ files: [{ path: 'refs/rates.md', size: 120 }] });

      // Act
      renderCard(skill);

      // Assert
      expect({
        id: screen.getByText('vat-rules').textContent,
        description: screen.getByText('How VAT is rounded.').textContent,
        files: screen.getByRole('list', { name: 'Files of vat-rules' }).textContent,
      }).toEqual({
        id: 'vat-rules',
        description: 'How VAT is rounded.',
        files: 'refs/rates.md120 B',
      });
    });

    it('shows no file list for a skill of one file', () => {
      // Arrange / Act
      renderCard();

      // Assert
      expect(screen.queryByRole('list', { name: 'Files of vat-rules' })).toBeNull();
    });
  });

  describe('Behavior', () => {
    it('shows its SKILL.md once asked, and hides it again', async () => {
      // Arrange
      const { user } = renderCard();

      // Act
      await user.click(screen.getByRole('button', { name: 'Show the full text' }));
      const shown = screen.queryByText(/Round half up\./)?.textContent;
      await user.click(screen.getByRole('button', { name: 'Hide the full text' }));

      // Assert
      expect({ shown, hidden: screen.queryByText(/Round half up\./) }).toEqual({
        shown: '---\nname: vat-rules\n---\nRound half up.',
        hidden: null,
      });
    });

    it('keeps the skill', async () => {
      // Arrange
      const { user, client } = renderCard();

      // Act
      await user.click(screen.getByRole('button', { name: 'Keep vat-rules' }));

      // Assert
      expect(sent(client)).toEqual([['libraryProposals.keep', { kind: 'skill', id: 'vat-rules' }]]);
    });

    it('drops the skill', async () => {
      // Arrange
      const { user, client } = renderCard();

      // Act
      await user.click(screen.getByRole('button', { name: 'Drop vat-rules' }));

      // Assert
      expect(sent(client)).toEqual([['libraryProposals.drop', { kind: 'skill', id: 'vat-rules' }]]);
    });
  });

  describe('Error handling', () => {
    it('shows the refusal', async () => {
      // Arrange
      const client = new FakeOfficeClient();
      client.commandResults['libraryProposals.keep'] = Fail(
        new OfficeFailure({ name: 'InvalidSkillFailure', message: 'The name vat-rules is taken.' }),
      );
      const { user } = renderCard(aSkillProposal(), client);

      // Act
      await user.click(screen.getByRole('button', { name: 'Keep vat-rules' }));

      // Assert
      expect((await screen.findByText('The name vat-rules is taken.')).textContent).toBe(
        'The name vat-rules is taken.',
      );
    });
  });
});
