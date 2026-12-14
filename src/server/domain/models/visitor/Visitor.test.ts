import { byActivity, moveInPrompt, type Visitor } from './Visitor';

const visitor: Visitor = { sessionId: 's1', floorId: 'f1', harnessId: 'h1', canMoveIn: true };

describe('Visitor', () => {
  it('opens a moved-in task with what the session was doing, or says it came from outside', () => {
    // Act
    const named = moveInPrompt({ ...visitor, title: ' Tidy the cart ' });
    const unnamed = moveInPrompt(visitor);

    // Assert
    expect([named.split('\n')[0], unnamed.split('\n')[0], named]).toEqual([
      'Tidy the cart',
      'A session from outside the office',
      expect.stringContaining('[Moved in] This session began outside the office'),
    ]);
  });

  it('puts the most recently active first, and those that never said last', () => {
    // Arrange
    const older = { ...visitor, sessionId: 'older', updatedAt: '2026-12-01T00:00:00.000Z' };
    const newer = { ...visitor, sessionId: 'newer', updatedAt: '2026-12-02T00:00:00.000Z' };

    // Act
    const sorted = [visitor, older, newer].sort(byActivity).map((each) => each.sessionId);

    // Assert
    expect(sorted).toEqual(['newer', 'older', 's1']);
  });
});
