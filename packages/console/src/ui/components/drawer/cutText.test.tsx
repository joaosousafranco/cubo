import { screen } from '@testing-library/react';

import { aSnapshot, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { cutText } from './cutText';
import { RequestCard } from './PermissionCard';
import { TranscriptEntryView } from './TranscriptEntryView';

const en = i18n.getFixedT('en');
const pt = i18n.getFixedT('pt-PT');

describe('cut texts', () => {
  it.each([
    [en, undefined, 'abc'],
    [en, 1, 'abc… (cut: 1 more character)'],
    [en, 5, 'abc… (cut: 5 more characters)'],
    [pt, 1, 'abc… (cortado: mais 1 carácter)'],
    [pt, 5, 'abc… (cortado: mais 5 caracteres)'],
  ])('says in the reader’s language how much was left off (%#)', (t, more, expected) => {
    // Arrange
    const text = 'abc';

    // Act
    const shown = cutText(t, text, more);

    // Assert
    expect(shown).toBe(expected);
  });

  it('says it on a card’s title', () => {
    // Arrange
    const request = {
      id: 'p1',
      title: 'echo',
      titleCut: 5,
      options: [],
      requestedAt: NOW,
    };

    // Act
    renderWithOffice(<RequestCard request={request} personName="Ada" onAnswer={() => {}} />, {
      snapshot: aSnapshot(),
    });

    // Assert
    expect(screen.getByText('echo… (cut: 5 more characters)').tagName).toBe('P');
  });

  it('says it on a refusal noted in a conversation', () => {
    // Arrange
    const entry = {
      kind: 'permission' as const,
      id: 'e1',
      title: 'echo',
      titleCut: 5,
      outcome: 'auto-denied' as const,
      at: NOW,
    };

    // Act
    renderWithOffice(<TranscriptEntryView entry={entry} />);

    // Assert
    expect(screen.getByText('echo… (cut: 5 more characters)')).toBeInTheDocument();
  });
});
