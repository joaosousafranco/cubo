import type { TaskView } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { FakeOfficeClient } from '../../../../test/FakeOfficeClient';
import { aSnapshot, aTask } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import { settle } from '../../../../test/settle';
import i18n from '../../i18n/i18n';
import { NeedsQuestions } from './NeedsQuestions';

const ASKS = aTask({
  status: 'idle',
  needsReply: [
    { text: 'Update the docs too?', options: ['Yes', 'No'] },
    { text: 'Which database?', options: ['Postgres', 'SQLite'] },
  ],
});

const RECOMMENDS = aTask({
  status: 'idle',
  needsReply: [
    {
      text: 'What would you like done?',
      options: ['Build or fix something', 'Clarify an idea', 'Rank the backlog'],
      recommended: 'Build or fix something',
    },
  ],
});

const ANSWERED = aTask({ ...ASKS, queuedMessages: ['Update the docs too?\n→ Yes'] });

const NEXT = aTask({
  status: 'idle',
  needsReply: [{ text: 'Then?', options: ['G', 'H'], recommended: 'H' }],
});

/** A task whose answer waits in the queue, and a button that takes it back. */
function Cancelling() {
  const [task, setTask] = useState<TaskView>(ANSWERED);
  return (
    <>
      <button type="button" onClick={() => setTask(ASKS)}>
        take back
      </button>
      <NeedsQuestions task={task} personName="Ada" />
    </>
  );
}

/** A task whose next turn asks new questions, at the click of a button. */
function Turns() {
  const [task, setTask] = useState<TaskView>(RECOMMENDS);
  return (
    <>
      <button type="button" onClick={() => setTask(NEXT)}>
        next turn
      </button>
      <NeedsQuestions task={task} personName="Ada" />
    </>
  );
}

const RECOMMENDS_NOTE = 'Grace Hopper recommends this one. Pick another answer to change it.';
const RECOMMENDED_NOTE = 'Grace Hopper recommended “Build or fix something”.';

const render = (task: TaskView, personName = 'Ada') =>
  renderWithOffice(<NeedsQuestions task={task} personName={personName} />, {
    snapshot: aSnapshot({ tasks: [task] }),
  });

const send = () => screen.getByRole('button', { name: /^(Send|Enviar)/ });

describe('NeedsQuestions', () => {
  it('offers the answers the reply names and sends the picked ones as one message', async () => {
    // Arrange
    const { user, client } = render(ASKS);
    const box = screen.getByRole('region', { name: 'Ada needs you' });

    // Act
    const disabled = send().hasAttribute('disabled');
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
          input: {
            taskId: 'task-1',
            text: 'Update the docs too?\n→ Yes\n\nWhich database?\n→ Postgres',
          },
        },
      ],
    });
  });

  it.each([
    { language: 'en', none: 'Send answers', one: 'Send this answer', two: 'Send these 2 answers' },
    {
      language: 'pt-PT',
      none: 'Enviar respostas',
      one: 'Enviar esta resposta',
      two: 'Enviar estas 2 respostas',
    },
  ])(
    'names Send without a count while nothing is picked, and with its plural once answers are ($language)',
    async ({ language, none, one, two }) => {
      // Arrange
      await act(() => i18n.changeLanguage(language));
      const { user } = render(ASKS);
      const before = { label: send().textContent, disabled: send().hasAttribute('disabled') };

      // Act
      await user.click(screen.getByRole('button', { name: 'Yes' }));
      const first = send().textContent;
      await user.click(screen.getByRole('button', { name: 'SQLite' }));

      // Assert
      expect({ before, first, second: send().textContent }).toEqual({
        before: { label: none, disabled: true },
        first: one,
        second: two,
      });
      await act(() => i18n.changeLanguage('en'));
    },
  );

  it('hides the card while the answer waits in the queue, and brings it back when the answer is taken back', async () => {
    // Arrange
    const { user } = renderWithOffice(<Cancelling />, {
      snapshot: aSnapshot({ tasks: [ANSWERED] }),
    });
    const card = () => screen.queryByRole('region', { name: 'Ada needs you' });

    // Act
    const hidden = card();
    await user.click(screen.getByRole('button', { name: 'take back' }));

    // Assert
    expect({ hidden, back: card() !== null }).toEqual({ hidden: null, back: true });
  });

  it('keeps the button off while the answer is being sent, so it goes once', async () => {
    // Arrange
    const client = new FakeOfficeClient();
    client.heldCommands.add('tasks.send');
    const { user } = renderWithOffice(<NeedsQuestions task={RECOMMENDS} personName="Ada" />, {
      client,
      snapshot: aSnapshot({ tasks: [RECOMMENDS] }),
    });

    // Act
    await user.dblClick(send());

    // Assert
    expect({ sent: client.commands.length, disabled: send().hasAttribute('disabled') }).toEqual({
      sent: 1,
      disabled: true,
    });
  });

  it('shows no pick, star or note, and keeps Send off, when nothing is recommended', () => {
    // Act
    render(ASKS);

    // Assert
    expect({
      pressed: screen.queryAllByRole('button', { pressed: true }),
      stars: screen.queryAllByText('★'),
      note: screen.queryByText(/recommend/),
      disabled: send().hasAttribute('disabled'),
    }).toEqual({ pressed: [], stars: [], note: null, disabled: true });
  });

  it('opens with the recommended answer picked and starred, so one click on Send accepts it', async () => {
    // Arrange
    const { user, client } = render(RECOMMENDS, 'Grace Hopper');
    const recommended = screen.getByRole('button', { name: 'Build or fix something' });
    const note = screen.getByText(RECOMMENDS_NOTE);

    // Act
    const state = {
      pressed: screen.getAllByRole('button', { pressed: true }).map((button) => button.textContent),
      star: within(recommended).getByText('★').getAttribute('aria-hidden'),
      describedBy: recommended.getAttribute('aria-describedby') === note.id,
      note: note.textContent,
      noteStar: within(note).getByText('★').getAttribute('aria-hidden'),
      live: note.getAttribute('aria-live'),
      send: send().textContent,
    };
    await user.click(send());

    // Assert
    expect({ state, commands: client.commands }).toEqual({
      state: {
        pressed: ['★Build or fix something'],
        star: 'true',
        describedBy: true,
        note: `★ ${RECOMMENDS_NOTE}`,
        noteStar: 'true',
        live: 'polite',
        send: 'Send this answer',
      },
      commands: [
        {
          name: 'tasks.send',
          input: { taskId: 'task-1', text: 'What would you like done?\n→ Build or fix something' },
        },
      ],
    });
  });

  it('moves the pick to another answer, keeping the star and saying what was recommended', async () => {
    // Arrange
    const { user, client } = render(RECOMMENDS, 'Grace Hopper');

    // Act
    await user.click(screen.getByRole('button', { name: 'Clarify an idea' }));
    const state = {
      pressed: screen.getAllByRole('button', { pressed: true }).map((button) => button.textContent),
      star:
        within(screen.getByRole('button', { name: 'Build or fix something' })).queryByText('★') !==
        null,
      note: screen.getByText(RECOMMENDED_NOTE).textContent,
    };
    await user.click(send());

    // Assert
    expect({ state, commands: client.commands }).toEqual({
      state: { pressed: ['Clarify an idea'], star: true, note: `★ ${RECOMMENDED_NOTE}` },
      commands: [
        {
          name: 'tasks.send',
          input: { taskId: 'task-1', text: 'What would you like done?\n→ Clarify an idea' },
        },
      ],
    });
  });

  it('clears the recommended answer when it is clicked again', async () => {
    // Arrange
    const { user } = render(RECOMMENDS, 'Grace Hopper');

    // Act
    await user.click(screen.getByRole('button', { name: 'Build or fix something' }));

    // Assert
    expect({
      pressed: screen
        .getByRole('button', { name: 'Build or fix something' })
        .getAttribute('aria-pressed'),
      disabled: send().hasAttribute('disabled'),
      note: screen.getByText(RECOMMENDED_NOTE) !== null,
    }).toEqual({ pressed: 'false', disabled: true, note: true });
  });

  it('unpicks the recommended answer for one of the user’s own, sent only once written', async () => {
    // Arrange
    const { user, client } = render(RECOMMENDS, 'Grace Hopper');

    // Act
    await user.click(screen.getByRole('button', { name: 'Other' }));
    const field = screen.getByRole('textbox', {
      name: 'Your own answer to: What would you like done?',
    });
    const state = {
      focused: document.activeElement === field,
      recommended: screen
        .getByRole('button', { name: 'Build or fix something' })
        .getAttribute('aria-pressed'),
      blank: send().hasAttribute('disabled'),
    };
    await user.type(field, '  Write the docs  ');
    await user.click(screen.getByRole('button', { name: 'Send this answer' }));

    // Assert
    expect({ state, commands: client.commands }).toEqual({
      state: { focused: true, recommended: 'false', blank: true },
      commands: [
        {
          name: 'tasks.send',
          input: { taskId: 'task-1', text: 'What would you like done?\n→ Write the docs' },
        },
      ],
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

  it('picks each question’s own recommendation and counts every answer picked', async () => {
    // Arrange
    const task = aTask({
      status: 'idle',
      needsReply: [
        { text: 'Q1?', options: ['A', 'B'], recommended: 'B' },
        { text: 'Q2?', options: ['C', 'D'] },
        { text: 'Q3?', options: ['E', 'F'], recommended: 'E' },
      ],
    });
    const { user, client } = render(task);
    const [q1, q2, q3] = screen.getAllByRole('listitem');

    // Act
    const state = {
      pressed: screen.getAllByRole('button', { pressed: true }).map((button) => button.textContent),
      notes: [q1, q2, q3].map((item) => within(item!).queryByText(/recommends this one/) !== null),
      send: send().textContent,
    };
    await user.click(within(q2!).getByRole('button', { name: 'C' }));
    const after = send().textContent;
    await user.click(send());

    // Assert
    expect({ state, after, commands: client.commands }).toEqual({
      state: { pressed: ['★B', '★E'], notes: [true, false, true], send: 'Send these 2 answers' },
      after: 'Send these 3 answers',
      commands: [
        {
          name: 'tasks.send',
          input: { taskId: 'task-1', text: 'Q1?\n→ B\n\nQ2?\n→ C\n\nQ3?\n→ E' },
        },
      ],
    });
  });

  it('shows only a box for an open question, counted once written', async () => {
    // Arrange
    const task = aTask({
      status: 'idle',
      needsReply: [{ text: 'What should it be called?', options: [] }],
    });
    const { user, client } = render(task);

    // Act
    const buttons = screen.getAllByRole('button').map((button) => button.textContent);
    const disabled = send().hasAttribute('disabled');
    await user.type(
      screen.getByRole('textbox', { name: 'Your own answer to: What should it be called?' }),
      '   ',
    );
    const blank = send().hasAttribute('disabled');
    await user.type(screen.getByRole('textbox'), 'Cubo');
    await user.click(send());

    // Assert
    expect({ buttons, disabled, blank, commands: client.commands }).toEqual({
      buttons: ['Send answers'],
      disabled: true,
      blank: true,
      commands: [
        {
          name: 'tasks.send',
          input: { taskId: 'task-1', text: 'What should it be called?\n→ Cubo' },
        },
      ],
    });
  });

  it('ignores a recommendation that names none of the answers', () => {
    // Act
    render(
      aTask({
        status: 'idle',
        needsReply: [{ text: 'Which?', options: ['A', 'B'], recommended: 'Z' }],
      }),
    );

    // Assert
    expect({
      pressed: screen.queryAllByRole('button', { pressed: true }),
      note: screen.queryByText(/recommend/),
    }).toEqual({
      pressed: [],
      note: null,
    });
  });

  it('picks the new recommendations when new questions arrive', async () => {
    // Arrange
    const { user } = renderWithOffice(<Turns />, { snapshot: aSnapshot({ tasks: [RECOMMENDS] }) });
    await user.click(screen.getByRole('button', { name: 'Clarify an idea' }));

    // Act
    await user.click(screen.getByRole('button', { name: 'next turn' }));

    // Assert
    expect(
      screen.getAllByRole('button', { pressed: true }).map((button) => button.textContent),
    ).toEqual(['★H']);
  });

  it('says it in Portuguese', async () => {
    // Arrange
    const { user } = render(RECOMMENDS, 'Grace Hopper');

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const recommends = (
      await screen.findByText(
        'Grace Hopper recomenda esta opção. Escolha outra resposta para a mudar.',
      )
    ).textContent;
    const button = send().textContent;
    await user.click(screen.getByRole('button', { name: 'Clarify an idea' }));
    const recommended = screen.getByText(
      'Grace Hopper recomendou «Build or fix something».',
    ).textContent;

    // Assert
    expect({ recommends, button, recommended }).toEqual({
      recommends: '★ Grace Hopper recomenda esta opção. Escolha outra resposta para a mudar.',
      button: 'Enviar esta resposta',
      recommended: '★ Grace Hopper recomendou «Build or fix something».',
    });
  });

  it('rings every chip, picked, unpicked and Other, off the card when focused, and keeps a long word inside it', () => {
    // Act
    render(RECOMMENDS);

    // Assert
    const chips = screen.getAllByRole('button').filter((button) => button !== send());
    expect(
      chips.map((chip) => ({
        name: chip.textContent,
        pressed: chip.getAttribute('aria-pressed'),
        focus: [
          'focus-visible:outline-none',
          'focus-visible:ring-2',
          'focus-visible:ring-ring',
          'focus-visible:ring-offset-2',
          'focus-visible:ring-offset-background',
        ].every((name) => chip.classList.contains(name)),
        wraps: ['max-w-full', '[overflow-wrap:anywhere]'].every((name) =>
          chip.classList.contains(name),
        ),
      })),
    ).toEqual([
      { name: '★Build or fix something', pressed: 'true', focus: true, wraps: true },
      { name: 'Clarify an idea', pressed: 'false', focus: true, wraps: true },
      { name: 'Rank the backlog', pressed: 'false', focus: true, wraps: true },
      { name: 'Other', pressed: 'false', focus: true, wraps: true },
    ]);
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

  describe('embedded', () => {
    it('keeps its accessible name without the visible heading and shows the actions beside Send', async () => {
      // Arrange
      renderWithOffice(
        <NeedsQuestions
          task={ASKS}
          personName="Ada"
          embedded
          actions={<button type="button">Open it</button>}
        />,
        { snapshot: aSnapshot({ tasks: [ASKS] }) },
      );

      // Act
      await settle();
      const region = screen.getByRole('region', { name: 'Ada needs you' });

      // Assert
      expect({
        heading: screen.queryByRole('heading', { name: 'Ada needs you' }),
        send: within(region).getAllByRole('button', { name: /^Send/ }).length,
        action: within(region).getByRole('button', { name: 'Open it' }).textContent,
      }).toEqual({ heading: null, send: 1, action: 'Open it' });
    });

    it('still shows the heading when it is not embedded', async () => {
      // Arrange
      render(ASKS, 'Ada');

      // Act
      await settle();

      // Assert
      expect(screen.getByRole('heading', { name: 'Ada needs you' })).toBeTruthy();
    });
  });
});
describe('NeedsQuestions with characters that would not show', () => {
  it('writes them out on its answers, and sends the answer as it was written', async () => {
    // Arrange
    const task = aTask({
      status: 'idle',
      needsReply: [{ text: 'Which?', options: ['A\u200BB', 'C'], recommended: 'A\u200BB' }],
    });
    const { user, client } = render(task);
    const note = screen.getByText(/recommends this one/);

    // Act
    await user.click(screen.getByRole('button', { name: /Send/ }));
    await settle();

    // Assert
    expect({
      shown: screen.getByRole('button', { pressed: true }).textContent,
      note: note.textContent,
      sent: client.commands.map((command) => command.input),
    }).toEqual({
      shown: '★A\\u200bB',
      note: expect.stringContaining('Ada recommends this one.'),
      sent: [{ taskId: task.id, text: expect.stringContaining('A\u200BB') }],
    });
  });

  it('writes them out in what was recommended, once another answer is picked', async () => {
    // Arrange
    const { user } = render(
      aTask({
        status: 'idle',
        needsReply: [{ text: 'Which?', options: ['A\u200BB', 'C'], recommended: 'A\u200BB' }],
      }),
    );

    // Act
    await user.click(screen.getByRole('button', { name: 'C' }));

    // Assert
    expect(screen.getByText(/Ada recommended/)).toHaveTextContent('“A\\u200bB”');
  });
});
