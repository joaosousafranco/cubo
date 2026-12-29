import { Fail } from '@jsfsi-core/ts-crossplatform';
import { act, screen } from '@testing-library/react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot, aTask, aToolProposal } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { OfficeFailure } from '../../../domain/models/OfficeFailure';
import { useSnapshot } from '../../app/OfficeHooks';
import { TaskToolProposals } from './TaskToolProposals';

/** The task room's list, fed by the office's snapshot as the room is. */
function Room() {
  const [task] = useSnapshot().tasks;
  return task ? <TaskToolProposals task={task} /> : null;
}

const replaced = () =>
  aToolProposal({
    state: 'failed',
    replaced: true,
    install: { approvedAt: '2025-01-01T00:00:00.000Z', approvedVersion: '1.7.1' },
  });

describe('TaskToolProposals', () => {
  it('says a replaced card was removed, and takes focus there', async () => {
    // Arrange
    const tasks = [aTask({ id: 'task-1' })];
    const client = new FakeOfficeClient();
    const { user } = renderWithOffice(<Room />, {
      client,
      snapshot: aSnapshot({ tasks, toolProposals: [replaced()] }),
    });
    await user.click(await screen.findByRole('button', { name: 'Remove from the list' }));

    // Act
    act(() => client.emit({ type: 'snapshot', snapshot: aSnapshot({ tasks }) }));

    // Assert
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.getByText('jq: removed from the list.')).toHaveFocus();
  });

  it('shows the replaced card, with nothing declined, after the office refuses a stale Decline', async () => {
    // Arrange
    const tasks = [aTask({ id: 'task-1' })];
    const client = new FakeOfficeClient();
    client.commandResults['toolProposals.decline'] = Fail(
      new OfficeFailure({ name: 'ProposalRefusal', why: 'state', message: 'x' }),
    );
    const { user } = renderWithOffice(<Room />, {
      client,
      snapshot: aSnapshot({ tasks, toolProposals: [aToolProposal()] }),
    });
    await user.click(await screen.findByRole('button', { name: 'Decline' }));

    // Act
    act(() =>
      client.emit({
        type: 'snapshot',
        snapshot: aSnapshot({ tasks, toolProposals: [replaced()] }),
      }),
    );

    // Assert
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Nothing changed: this proposal is no longer waiting for your decision.',
    );
    expect(
      screen.getByText('A newer proposal of this tool replaced this one.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove from the list' })).toBeInTheDocument();
    expect(screen.queryByText(/Declined/)).not.toBeInTheDocument();
  });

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
