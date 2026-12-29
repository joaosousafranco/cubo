import { screen } from '@testing-library/react';

import { aSnapshot, NOW } from '../../../../test/fixtures';
import { renderWithOffice } from '../../../../test/renderWithOffice';
import i18n from '../../i18n/i18n';
import { needText } from '../people/StatusBadge';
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

  it.each([
    [en, undefined, 'approve echo'],
    [en, 40, 'approve echo… (cut: 40 more characters)'],
    [pt, undefined, 'aprovar echo'],
    [pt, 40, 'aprovar echo… (cortado: mais 40 caracteres)'],
  ])('says it in what a task that needs the user waits for (%#)', (t, titleCut, expected) => {
    // Arrange
    const display = { state: 'needsYou' as const, need: 'approve' as const, title: 'echo' };

    // Act
    const shown = needText(t, { ...display, ...(titleCut ? { titleCut } : {}) });

    // Assert
    expect(shown).toBe(expected);
  });

  it('marks a title’s line breaks in the one line a status has', () => {
    // Arrange
    const title = 'cd app  \r\n\n  npm test\rnpm run build';

    // Act
    const shown = needText(en, { state: 'needsYou', need: 'approve', title });

    // Assert
    expect(shown).toBe('approve cd app ⏎ npm test ⏎ npm run build');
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
