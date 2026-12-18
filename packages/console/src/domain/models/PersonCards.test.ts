import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';

import { aSnapshot, aTask, NOW } from '../../../test/fixtures';
import { PersonCards } from './PersonCards';

describe('PersonCards', () => {
  const personCards = new PersonCards();

  it('lists a person’s last closed tasks, the latest first, without the parts colleagues did', () => {
    // Arrange
    const snapshot = aSnapshot({
      tasks: [
        aTask({ id: 'old', status: 'closed', closedAt: '2026-12-01T10:00:00.000Z' }),
        aTask({ id: 'new', status: 'closed', closedAt: '2026-12-10T10:00:00.000Z' }),
        aTask({ id: 'unstamped', status: 'closed', updatedAt: '2026-12-05T10:00:00.000Z' }),
        aTask({ id: 'part', status: 'closed', parentTaskId: 'new' }),
        aTask({ id: 'open', status: 'working' }),
        aTask({ id: 'theirs', status: 'closed', staffId: 'staff-2' }),
      ],
    });

    // Act
    const recent = personCards.recentTasksOf(snapshot, 'staff-1', 2);

    // Assert
    expect(recent.map((task) => task.id)).toEqual(['new', 'unstamped']);
  });

  it('finds the step the plan is on', () => {
    // Arrange
    const plan = [
      { content: 'Read', status: 'completed', priority: 'medium' },
      { content: 'Write', status: 'in_progress', priority: 'medium' },
    ] as const;

    // Act
    const steps = [personCards.currentStep(aTask({ plan })), personCards.currentStep(aTask())];

    // Assert
    expect(steps).toEqual(['Write', undefined]);
  });

  it('finds the latest chat with a person', () => {
    // Arrange
    const chat = { floorId: 'floor-1', title: 'Q', startedAt: NOW, working: false };
    const snapshot = aSnapshot({
      floorChats: [
        { ...chat, id: 'floor', updatedAt: '2026-12-11T12:00:00.000Z' },
        { ...chat, id: 'older', staffId: 'staff-1', updatedAt: '2026-12-11T09:00:00.000Z' },
        { ...chat, id: 'newer', staffId: 'staff-1', updatedAt: '2026-12-11T11:00:00.000Z' },
      ],
    });

    // Act
    const latest = personCards.latestChatOf(snapshot, 'staff-1');

    // Assert
    expect(latest?.id).toBe('newer');
  });

  it('writes a conversation as a brief, leaving the tools and thoughts out', () => {
    // Arrange
    const entries: TranscriptEntry[] = [
      { kind: 'user', id: '1', text: 'Why is VAT off?', at: NOW },
      { kind: 'thought', id: '2', text: 'hmm', at: NOW },
      { kind: 'agent', id: '3', text: 'Rounding.', at: NOW },
    ];

    // Act
    const brief = personCards.conversationBrief(entries, { you: 'You', person: 'Ada' });

    // Assert
    expect(brief).toBe('You: Why is VAT off?\n\nAda: Rounding.');
  });

  it.each([
    [42, { unit: 'minutes', count: 42 }],
    [150, { unit: 'hours', count: 2 }],
    [3000, { unit: 'days', count: 2 }],
  ] as const)('says %d minutes as %o', (minutes, expected) => {
    // Act
    const said = personCards.elapsed(minutes);

    // Assert
    expect(said).toEqual(expected);
  });
});
