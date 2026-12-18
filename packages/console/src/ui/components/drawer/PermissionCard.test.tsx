import type { PermissionRequestView } from '@cubo/contract/contract/OfficeSnapshot';
import { act, screen, within } from '@testing-library/react';

import { aSnapshot, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { RequestCard } from './PermissionCard';

function aQuestion(names: string[], recommended?: string): PermissionRequestView {
  return {
    id: 'question:pick',
    title: 'Which one?',
    question: true,
    options: [
      ...names.map((name, index) => ({
        id: `choice:${index}`,
        name,
        kind: 'allow_once' as const,
        ...(name === recommended ? { recommended: true } : {}),
      })),
      { id: 'office:decline', name: 'Decline', kind: 'reject_once' as const },
    ],
    requestedAt: NOW,
  };
}

function renderCard(request: PermissionRequestView, answers: string[] = []) {
  return renderWithOffice(
    <RequestCard request={request} personName="Ada" onAnswer={(id) => answers.push(id)} />,
    {
      snapshot: aSnapshot(),
    },
  );
}

/** What a person sees on each button: its text, the note it points to and whether it is pressed. */
function buttons() {
  return screen.getAllByRole('button').map((button) => ({
    text: button.textContent,
    note: document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent,
    pressed: button.getAttribute('aria-pressed'),
  }));
}

describe('RequestCard', () => {
  it.each([
    ['a listed value', ['A', 'B', 'C'], 'B'],
    ['a titled value', ['Small steps', 'One go'], 'One go'],
    ['yes', ['Yes', 'No'], 'Yes'],
    ['no', ['Yes', 'No'], 'No'],
  ])(
    'stars only the recommended choice, %s, and points it to the note, pressing none',
    (_, names, recommended) => {
      // Arrange
      const answers: string[] = [];

      // Act
      renderCard(aQuestion(names, recommended), answers);

      // Assert
      expect({ buttons: buttons(), answers }).toEqual({
        buttons: [
          ...names.map((name) =>
            name === recommended
              ? { text: `★${name}`, note: '★ Ada recommends this one.', pressed: null }
              : { text: name, note: undefined, pressed: null },
          ),
          { text: 'Decline', note: undefined, pressed: null },
        ],
        answers: [],
      });
    },
  );

  it('shows no star and no note when no choice is recommended', () => {
    // Act
    renderCard(aQuestion(['A', 'B']));

    // Assert
    expect({
      stars: screen.queryAllByText('★'),
      note: screen.queryByText(/recommends/),
      buttons: buttons(),
    }).toEqual({
      stars: [],
      note: null,
      buttons: [
        { text: 'A', note: undefined, pressed: null },
        { text: 'B', note: undefined, pressed: null },
        { text: 'Decline', note: undefined, pressed: null },
      ],
    });
  });

  it('sends the choice picked as it is, whether or not it is the recommended one', async () => {
    // Arrange
    const answers: string[] = [];
    const { user } = renderCard(aQuestion(['red', 'blue'], 'blue'), answers);

    // Act
    await user.click(screen.getByRole('button', { name: 'red' }));

    // Assert
    expect(answers).toEqual(['choice:0']);
  });

  it('keeps a gap between the star and a short choice, leaving the name as the plain label', () => {
    // Act
    renderCard(aQuestion(['Allow once', 'Deny'], 'Allow once'));

    // Assert
    const button = screen.getByRole('button', { name: 'Allow once' });
    const star = within(button).getByText('★');
    expect({
      gap: star.classList.contains('mr-1.5'),
      hidden: star.getAttribute('aria-hidden'),
    }).toEqual({
      gap: true,
      hidden: 'true',
    });
  });

  it('lets a long choice wrap inside the card, with the star beside its first word', () => {
    // Arrange
    const long =
      'Allow this once and also remember it for every later edit under the docs folder of this project, please';

    // Act
    renderCard(aQuestion([long], long));

    // Assert
    const button = screen.getByRole('button', { name: long });
    expect({
      wraps: ['h-auto', 'max-w-full', 'whitespace-normal', '[overflow-wrap:anywhere]'].every(
        (name) => button.classList.contains(name),
      ),
      nowrap: button.classList.contains('whitespace-nowrap') || button.classList.contains('h-8'),
      runs: Array.from(button.children, (child) => child.textContent),
    }).toEqual({ wraps: true, nowrap: false, runs: [`★${long}`] });
  });

  it('says who recommends it in Portuguese', async () => {
    // Arrange
    renderCard(aQuestion(['A', 'B'], 'B'));

    // Act
    await act(() => i18n.changeLanguage('pt-PT'));
    const note = await screen.findByText('Ada recomenda esta opção.');
    const described = within(screen.getByRole('region'))
      .getAllByRole('button')[1]!
      .getAttribute('aria-describedby');
    const text = note.textContent;

    // Assert
    expect({ text, described: described === note.id }).toEqual({
      text: '★ Ada recomenda esta opção.',
      described: true,
    });
  });
});
