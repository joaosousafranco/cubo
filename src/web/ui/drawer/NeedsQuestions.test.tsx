import { screen, within } from '@testing-library/react';

import type { TaskView } from '#shared/contract/OfficeSnapshot';

import { aSnapshot, aTask } from '../../test/fixtures';
import { renderWithOffice } from '../../test/renderWithOffice';
import { NeedsQuestions } from './NeedsQuestions';

const ASKS = aTask({
  status: 'idle',
  needsReply: [
    { text: 'Update the docs too?', options: [] },
    { text: 'Which database?', options: ['Postgres', 'SQLite'] },
  ],
});

const render = (task: TaskView) =>
  renderWithOffice(<NeedsQuestions task={task} personName="Ada" />, { snapshot: aSnapshot({ tasks: [task] }) });

describe('NeedsQuestions', () => {
  it('offers yes and no, or the answers the reply names, and sends the picked ones as one message', async () => {
    // Arrange
    const { user, client } = render(ASKS);
    const box = screen.getByRole('region', { name: 'Ada needs your reply' });

    // Act
    const before = within(box).getByRole('button', { name: 'Send these 0 answers' });
    const disabled = before.hasAttribute('disabled');
    await user.click(within(box).getByRole('button', { name: 'No' }));
    await user.click(within(box).getByRole('button', { name: 'Yes' }));
    await user.click(within(box).getByRole('button', { name: 'SQLite' }));
    await user.click(within(box).getByRole('button', { name: 'Postgres' }));
    await user.click(within(box).getByRole('button', { name: 'Send these 2 answers' }));

    // Assert
    expect({
      disabled,
      pressed: within(box).getByRole('button', { name: 'Yes' }).getAttribute('aria-pressed'),
      commands: client.commands,
    }).toEqual({
      disabled: true,
      pressed: 'true',
      commands: [
        {
          name: 'tasks.send',
          input: { taskId: 'task-1', text: 'Update the docs too?\n→ Yes\n\nWhich database?\n→ Postgres' },
        },
      ],
    });
  });

  it('always offers an answer of the user’s own, sent only once written', async () => {
    // Arrange
    const { user, client } = render(ASKS);
    const box = screen.getByRole('region', { name: 'Ada needs your reply' });

    // Act
    const others = within(box).getAllByRole('button', { name: 'Other' }).length;
    await user.click(within(box).getAllByRole('button', { name: 'Other' })[1]!);
    const field = within(box).getByRole('textbox', { name: 'Your own answer to: Which database?' });
    const focused = document.activeElement === field;
    const blank = within(box).getByRole('button', { name: /^Send/ }).textContent;
    await user.type(field, '  DuckDB  ');
    await user.click(within(box).getByRole('button', { name: 'Send this answer' }));

    // Assert
    expect({ others, focused, blank, commands: client.commands }).toEqual({
      others: 2,
      focused: true,
      blank: 'Send these 0 answers',
      commands: [{ name: 'tasks.send', input: { taskId: 'task-1', text: 'Which database?\n→ DuckDB' } }],
    });
  });

  it('closes the box when Other is picked again', async () => {
    // Arrange
    const { user } = render(ASKS);

    // Act
    await user.click(screen.getAllByRole('button', { name: 'Other' })[0]!);
    await user.click(screen.getAllByRole('button', { name: 'Other' })[0]!);

    // Assert
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('takes back an answer picked twice', async () => {
    // Arrange
    const { user } = render(ASKS);

    // Act
    await user.click(screen.getByRole('button', { name: 'Yes' }));
    await user.click(screen.getByRole('button', { name: 'Yes' }));

    // Assert
    expect(screen.getByRole('button', { name: /^Send/ })).toHaveTextContent('Send these 0 answers');
  });

  it('says it for one answer', async () => {
    // Arrange
    const { user } = render(ASKS);

    // Act
    await user.click(screen.getByRole('button', { name: 'Yes' }));

    // Assert
    expect(screen.getByRole('button', { name: 'Send this answer' })).toBeEnabled();
  });

  it.each([
    ['a task at work', { ...ASKS, status: 'working' as const }],
    ['a task with no questions', aTask({ status: 'idle' })],
  ])('shows nothing for %s', (_, task) => {
    // Act
    render(task);

    // Assert
    expect(screen.queryByRole('region')).toBeNull();
  });
});
