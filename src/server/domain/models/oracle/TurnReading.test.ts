import {
  lastReply,
  MAX_OPTIONS,
  MAX_QUESTIONS,
  parseTurnReading,
  READ_CHARS,
  turnReadingInstruction,
} from './TurnReading';

const AT = '2026-12-11T10:00:00.000Z';

describe('TurnReading', () => {
  describe('turnReadingInstruction', () => {
    it('quotes a short reply whole', () => {
      // Act
      const instruction = turnReadingInstruction('  Shall I also update the docs?  ');

      // Assert
      expect(instruction.split('\n').slice(0, 4)).toEqual([
        'An agent working for a user ended its turn with this reply:',
        '<<<',
        'Shall I also update the docs?',
        '>>>',
      ]);
    });

    it('quotes only the end of a long reply', () => {
      // Arrange
      const reply = `${'x'.repeat(READ_CHARS)}The end?`;

      // Act
      const quoted = turnReadingInstruction(reply).split('\n')[2]!;

      // Assert
      expect({ length: quoted.length, start: quoted[0], end: quoted.endsWith('The end?') }).toEqual({
        length: READ_CHARS + 1,
        start: '…',
        end: true,
      });
    });
  });

  describe('parseTurnReading', () => {
    it('reads each question with the answers it names, without repeats', () => {
      // Act
      const questions = parseTurnReading(
        [
          'Here you go:',
          'ask: Shall I update the docs?',
          'ASK: Which database? | "Postgres" | SQLite | SQLite | ',
          'ask:   | orphan answer',
        ].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        { text: 'Shall I update the docs?', options: [] },
        { text: 'Which database?', options: ['Postgres', 'SQLite'] },
      ]);
    });

    it('reads nothing when the reply asks nothing', () => {
      // Act
      const questions = parseTurnReading('none');

      // Assert
      expect(questions).toEqual([]);
    });

    it('keeps at most the questions and answers the office shows', () => {
      // Arrange
      const options = Array.from({ length: MAX_OPTIONS + 2 }, (_, i) => `o${i}`).join(' | ');
      const answer = Array.from({ length: MAX_QUESTIONS + 2 }, (_, i) => `ask: Q${i}? | ${options}`).join('\n');

      // Act
      const questions = parseTurnReading(answer);

      // Assert
      expect({ count: questions.length, options: questions[0]?.options.length }).toEqual({
        count: MAX_QUESTIONS,
        options: MAX_OPTIONS,
      });
    });
  });

  describe('lastReply', () => {
    it('joins what the agent wrote after the last message it was sent', () => {
      // Act
      const reply = lastReply([
        { kind: 'agent', id: '1', text: 'Before.', at: AT },
        { kind: 'user', id: '2', text: 'Go on', at: AT },
        { kind: 'agent', id: '3', text: ' Done the first part. ', at: AT },
        { kind: 'notice', id: '4', severity: 'info', text: 'office:x', at: AT },
        { kind: 'agent', id: '5', text: '  ', at: AT },
        { kind: 'agent', id: '6', text: 'Shall I go on?', at: AT },
      ]);
      const none = lastReply([{ kind: 'user', id: '1', text: 'Hi', at: AT }]);

      // Assert
      expect({ reply, none }).toEqual({ reply: 'Done the first part.\n\nShall I go on?', none: '' });
    });
  });
});
