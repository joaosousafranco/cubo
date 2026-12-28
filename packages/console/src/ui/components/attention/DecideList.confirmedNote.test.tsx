import { TaskStates } from '@cubo/contract/kernel/TaskStates';
import { screen, within } from '@testing-library/react';
import { aSnapshot, aTask, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { Attention } from '../../../domain/models/Attention';
import { OfficeSelectors } from '../../../domain/models/OfficeSelectors';
import { Review } from '../../../domain/models/Review';
import { SentenceRules } from '../../../domain/models/SentenceRules';
import { DecideList } from './DecideList';

const ATTENTION = new Attention(
  new OfficeSelectors(new TaskStates()),
  new Review(new TaskStates()),
  new SentenceRules(new OfficeSelectors(new TaskStates())),
);

const notChecked = (id: string) =>
  aTask({
    id,
    status: 'waiting',
    pendingPermission: {
      id: `card-${id}`,
      title: 'Run the tests',
      digest: 'same',
      requestedAt: NOW,
      options: [{ id: 'yes', name: 'Allow once', kind: 'allow_once' }],
      review: { verdict: 'failed', cause: 'too-long', ms: 0, unchecked: ['Block spending money'] },
    },
  });

const render = (...ids: string[]) => {
  const snapshot = aSnapshot({ sentenceRules: true, tasks: ids.map(notChecked) });
  return renderWithOffice(
    <DecideList
      decisions={ATTENTION.decisions(snapshot)}
      ready={[]}
      onOpened={() => undefined}
    />,
    { snapshot },
  );
};

describe('DecideList · a note typed while the confirmation is open', () => {
  describe('happy path', () => {
    it('goes with the answer to all, as it reads when confirmed', async () => {
      // Arrange
      const { user, client } = render('task-1');
      const note = screen.getByRole('textbox');
      await user.type(note, 'only');
      await user.click(screen.getByRole('button', { name: 'Allow' }));

      // Act
      await user.type(note, ' this once');
      await user.click(screen.getByRole('button', { name: 'Allow anyway' }));

      // Assert
      expect(client.commands.map((command) => command.input)).toEqual([
        { taskId: 'task-1', cardId: 'card-task-1', optionId: 'yes', note: 'only this once' },
      ]);
    });

    it('goes with the answer to one of several', async () => {
      // Arrange
      const { user, client } = render('task-1', 'task-2');
      await user.click(screen.getByRole('button', { pressed: false }));
      const row = screen
        .getAllByRole('listitem')
        .find((each) => each.matches('li li') && within(each).queryByRole('button'))!;
      await user.click(within(row).getByRole('button', { name: 'Allow' }));

      // Act
      await user.type(screen.getByRole('textbox'), 'dry run first');
      await user.click(screen.getByRole('button', { name: 'Allow anyway' }));

      // Assert
      expect(client.commands.map((command) => command.input)).toEqual([
        expect.objectContaining({ note: 'dry run first' }),
      ]);
    });
  });
});
