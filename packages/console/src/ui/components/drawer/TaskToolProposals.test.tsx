import { screen } from '@testing-library/react';
import { aSnapshot, aTask, aToolProposal } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { TaskToolProposals } from './TaskToolProposals';

describe('TaskToolProposals', () => {
  it('shows a card for each tool this task asked for, whatever its state, and none for other tasks', async () => {
    // Arrange
    const task = aTask({ id: 'task-1' });
    const snapshot = aSnapshot({
      tasks: [task],
      toolProposals: [
        aToolProposal({ id: 'a', tool: 'jq' }),
        aToolProposal({ id: 'b', tool: 'git', state: 'declined', taskIds: ['task-1', 'task-2'] }),
        aToolProposal({ id: 'c', tool: 'rg', taskIds: ['task-2'] }),
      ],
    });

    // Act
    renderWithOffice(<TaskToolProposals task={task} />, { snapshot });

    // Assert
    expect(
      (await screen.findAllByRole('region')).map((card) => card.getAttribute('aria-label')),
    ).toEqual(['Tool proposal: jq', 'Tool proposal: git']);
  });
});
