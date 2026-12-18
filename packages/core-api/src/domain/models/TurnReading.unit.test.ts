import { TestModels } from '../../../test/TestModels';
import { MAX_OPTIONS, MAX_QUESTIONS, READ_CHARS, RECOMMENDED_MARK } from './TurnReading';

const models = new TestModels();

const AT = '2026-12-11T10:00:00.000Z';

describe('TurnReading', () => {
  describe('turnReadingInstruction', () => {
    it('quotes a short reply whole', () => {
      // Act
      const instruction = models.turnReading.turnReadingInstruction(
        '  Shall I also update the docs?  ',
      );

      // Assert
      expect(instruction.split('\n').slice(0, 4)).toEqual([
        'An agent working for a user ended its turn with this reply:',
        '<<<',
        'Shall I also update the docs?',
        '>>>',
      ]);
    });

    it('asks for the two answers of a yes-or-no question, none for an open one, and a mark only on a stated recommendation', () => {
      // Act
      const instruction = models.turnReading.turnReadingInstruction('Shall I ship?');

      // Assert
      expect({
        bar: instruction.includes('"Yes | No"'),
        yesNo: instruction.includes(
          'for a yes-or-no question list its two answers in the reply\'s language ("Yes, No", "Sim, Não")',
        ),
        open: instruction.includes('for an open question, one with no short answers, list none'),
        mark: instruction.includes(`put ${RECOMMENDED_MARK} before it`),
        once: instruction.includes('at most one answer per question'),
      }).toEqual({ bar: false, yesNo: true, open: true, mark: true, once: true });
    });

    it('quotes only the end of a long reply', () => {
      // Arrange
      const reply = `${'x'.repeat(READ_CHARS)}The end?`;

      // Act
      const quoted = models.turnReading.turnReadingInstruction(reply).split('\n')[2]!;

      // Assert
      expect({ length: quoted.length, start: quoted[0], end: quoted.endsWith('The end?') }).toEqual(
        {
          length: READ_CHARS + 1,
          start: '…',
          end: true,
        },
      );
    });
  });

  describe('parseTurnReading', () => {
    it('reads each question with the answers it names, without repeats', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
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

    it('reads the one answer marked as recommended, without its mark or a copied tag', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: What would you like done? | Build or fix something (Recommended) | [recommended] "Build or fix something" | Clarify an idea',
          'ask: Qual base de dados? | Postgres (Recomendado) | [RECOMMENDED] SQLite | [recommended] DuckDB',
          'ask: Which shape? | Round (recommended) | Square (Recomendada)',
          'ask: Shall I ship? | Yes | No',
          'ask: What should it be called?',
        ].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        {
          text: 'What would you like done?',
          options: ['Build or fix something', 'Clarify an idea'],
          recommended: 'Build or fix something',
        },
        { text: 'Qual base de dados?', options: ['Postgres', 'SQLite', 'DuckDB'] },
        { text: 'Which shape?', options: ['Round', 'Square'] },
        { text: 'Shall I ship?', options: ['Yes', 'No'] },
        { text: 'What should it be called?', options: [] },
      ]);
    });

    it('reads a yes-or-no question as its two answers in the reply’s language, recommending only when told', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: Shall I ship? | Yes | No',
          'ask: Posso publicar? | Sim | Não',
          'ask: Merge now? | [recommended] Yes | No',
        ].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        { text: 'Shall I ship?', options: ['Yes', 'No'] },
        { text: 'Posso publicar?', options: ['Sim', 'Não'] },
        { text: 'Merge now?', options: ['Yes', 'No'], recommended: 'Yes' },
      ]);
    });

    it('reads the mark wherever the answer carries it, with the colon or dash after it', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: Q1? | Foo [recommended] | Bar',
          'ask: Q2? | Bar | [recommended]: Foo',
          'ask: Q3? | [Recommended] - Foo | Bar',
          'ask: Q4? | Use [recommended] - the cache | Skip it',
        ].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        { text: 'Q1?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q2?', options: ['Bar', 'Foo'], recommended: 'Foo' },
        { text: 'Q3?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q4?', options: ['Use the cache', 'Skip it'], recommended: 'Use the cache' },
      ]);
    });

    it('reads a copied tag before, after or before the closing punctuation of an answer as its recommendation', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: Q1? | (Recommended) Foo | Bar',
          'ask: Q2? | Bar | Foo (Recommended).',
          'ask: Q3? | Sim (Recomendado) | Não',
          'ask: Q4? | (recomendada): Esta | Aquela',
        ].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        { text: 'Q1?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q2?', options: ['Bar', 'Foo'], recommended: 'Foo' },
        { text: 'Q3?', options: ['Sim', 'Não'], recommended: 'Sim' },
        { text: 'Q4?', options: ['Esta', 'Aquela'], recommended: 'Esta' },
      ]);
    });

    it('keeps the end punctuation the reply wrote before a closing tag or mark, dropping the spaces, commas and dashes', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: Q1? | Is it ok? (Recommended) | No',
          'ask: Q2? | Ship it! (Recommended) | No',
          'ask: Q3? | etc. (Recommended) | No',
          'ask: Q4? | Wait... (Recommended) | No',
          'ask: Q5? | Really?! - (Recomendado). | No',
          'ask: Q6? | Done. [recommended] | No',
          'ask: Q7? | Foo, (Recommended) | No',
          'ask: Q8? | Foo; :(Recommended) | No',
        ].join('\n'),
      );

      // Assert
      expect(questions.map((question) => question.options[0])).toEqual([
        'Is it ok?',
        'Ship it!',
        'etc.',
        'Wait...',
        'Really?!',
        'Done.',
        'Foo',
        'Foo',
      ]);
      expect(questions.map((question) => question.recommended)).toEqual([
        'Is it ok?',
        'Ship it!',
        'etc.',
        'Wait...',
        'Really?!',
        'Done.',
        'Foo',
        'Foo',
      ]);
    });

    it('drops the quotes, stars and backticks wrapping an answer before the end punctuation it keeps', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: Q1? | `Yes`? (Recommended) | No',
          'ask: Q2? | "Yes"? (Recommended) | No',
          'ask: Q3? | *Yes*! (Recommended) | No',
          'ask: Q4? | **Done**. [recommended] | No',
          'ask: Q5? | "Really"?! | No',
          "ask: Q6? | Don't? | No",
          'ask: Q7? | A 5" screen? | No',
          'ask: Q8? | Buy a 5"? | No',
        ].join('\n'),
      );

      // Assert
      expect(questions.map((question) => question.options[0])).toEqual([
        'Yes?',
        'Yes?',
        'Yes!',
        'Done.',
        'Really?!',
        "Don't?",
        'A 5" screen?',
        'Buy a 5"?',
      ]);
      expect(questions.map((question) => question.recommended)).toEqual([
        'Yes?',
        'Yes?',
        'Yes!',
        'Done.',
        undefined,
        undefined,
        undefined,
        undefined,
      ]);
    });

    it('keeps an end-punctuation answer whose wrapping leaves spaces inside it, still reading it as recommended', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: Q1? | ` .(Recommended) | No',
          'ask: Q2? | " ?(Recommended)" | No',
          'ask: Q3? | !(Recommended)*  * | No',
        ].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        { text: 'Q1?', options: ['.', 'No'], recommended: '.' },
        { text: 'Q2?', options: ['?', 'No'], recommended: '?' },
        { text: 'Q3?', options: ['!', 'No'], recommended: '!' },
      ]);
    });

    it('drops a dash before a closing tag or mark, and the punctuation after it, still reading the answer as recommended', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: Q1? | Foo - (Recommended) | Bar',
          'ask: Q2? | Foo — [recommended] | Bar',
          'ask: Q3? | Foo [recommended]. | Bar',
          'ask: Q4? | Foo – [recommended] - (Recomendada) | Bar',
          'ask: Q5? | Foo [recommended] - | Bar',
        ].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        { text: 'Q1?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q2?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q3?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q4?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q5?', options: ['Foo', 'Bar'], recommended: 'Foo' },
      ]);
    });

    it('keeps the answer’s own colon or dash after an opening mark or tag when no space, mark or tag follows it', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: Q1? | [recommended]-(beta) Foo | Bar',
          'ask: Q2? | (Recommended):[beta] Foo | Bar',
          'ask: Q3? | [Recommended]—x | Bar',
        ].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        { text: 'Q1?', options: ['-(beta) Foo', 'Bar'], recommended: '-(beta) Foo' },
        { text: 'Q2?', options: [':[beta] Foo', 'Bar'], recommended: ':[beta] Foo' },
        { text: 'Q3?', options: ['—x', 'Bar'], recommended: '—x' },
      ]);
    });

    it('reads a copied tag that opens a longer answer as its recommendation, dropping the tag', () => {
      // Act
      const [question] = models.turnReading.parseTurnReading(
        'ask: Who for? | (Recommended) for teams | for one',
      );

      // Assert
      expect(question).toEqual({
        text: 'Who for?',
        options: ['for teams', 'for one'],
        recommended: 'for teams',
      });
    });

    it('drops every mark or tag of a doubled one from the label, still reading the answer as recommended', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: Q1? | [recommended] [recommended] Foo | Bar',
          'ask: Q2? | Bar | Foo [recommended]: [Recommended]\t[recommended] | Baz',
          'ask: Q3? | Bar | Foo (Recommended) (Recommended)',
          'ask: Q4? | Foo (recomendada)\t(Recommended) | Bar',
          'ask: Q5? | (Recommended) (Recomendado): Foo | Bar',
          'ask: Q6? | Bar | Foo (Recommended). (Recommended).',
          'ask: Q7? | Foo (Recommended)(Recommended) | Bar',
        ].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        { text: 'Q1?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q2?', options: ['Bar', 'Foo', 'Baz'], recommended: 'Foo' },
        { text: 'Q3?', options: ['Bar', 'Foo'], recommended: 'Foo' },
        { text: 'Q4?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q5?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q6?', options: ['Bar', 'Foo'], recommended: 'Foo' },
        { text: 'Q7?', options: ['Foo', 'Bar'], recommended: 'Foo' },
      ]);
    });

    it('drops a doubled mark or tag joined by a colon or dash with no space after it, still reading the answer as recommended', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: Q1? | (Recommended):(Recommended): Foo | Bar',
          'ask: Q2? | Bar | [recommended] -(Recomendado) — Foo',
          'ask: Q3? | [recommended]:[recommended] Foo | Bar',
        ].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        { text: 'Q1?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q2?', options: ['Bar', 'Foo'], recommended: 'Foo' },
        { text: 'Q3?', options: ['Foo', 'Bar'], recommended: 'Foo' },
      ]);
    });

    it('reads answers with long runs of marks, or of tags split by punctuation that end in something else, in linear time', () => {
      // Arrange
      const tags = '(Recommended).'.repeat(10_000);
      const marks = '[recommended]'.repeat(10_000);
      const start = performance.now();

      // Act
      const questions = models.turnReading.parseTurnReading(
        `ask: Q1? | Foo ${tags}x | Bar\nask: Q2? | ${marks} Yes | No`,
      );

      // Assert
      expect(performance.now() - start).toBeLessThan(1000);
      expect(questions).toEqual([
        { text: 'Q1?', options: [`Foo ${tags}x`, 'Bar'] },
        { text: 'Q2?', options: ['Yes', 'No'], recommended: 'Yes' },
      ]);
    });

    it('reads answers with long runs of tags split by spaces in linear time', () => {
      // Arrange
      const tags = ' (Recommended)'.repeat(20_000);
      const start = performance.now();

      // Act
      const questions = models.turnReading.parseTurnReading(
        `ask: Q1? | Foo${tags} | Bar${tags}x | Baz`,
      );

      // Assert
      expect(performance.now() - start).toBeLessThan(1000);
      expect(questions[0]?.options[0]).toBe('Foo');
      expect(questions[0]?.recommended).toBe('Foo');
    });

    it('reads answers with long runs of spaces around a mark or a tag in linear time', () => {
      // Arrange
      const spaces = ' '.repeat(100_000);
      const answer = [
        `ask: Q1? | ${spaces}[recommended]${spaces}Yes${spaces} | No`,
        `ask: Q2? | Bar | Foo${spaces}(Recommended)${spaces}`,
        `ask: Q3? | Maybe${spaces}later | Now`,
      ].join('\n');
      const start = performance.now();

      // Act
      const questions = models.turnReading.parseTurnReading(answer);

      // Assert
      expect(performance.now() - start).toBeLessThan(1000);
      expect(questions).toEqual([
        { text: 'Q1?', options: ['Yes', 'No'], recommended: 'Yes' },
        { text: 'Q2?', options: ['Bar', 'Foo'], recommended: 'Foo' },
        { text: 'Q3?', options: [`Maybe${spaces}later`, 'Now'] },
      ]);
    });

    it('reads answers with long runs of punctuation and dashes, before a closing tag or mark or not, in linear time', () => {
      // Arrange
      const dots = ' . -'.repeat(50_000);
      const answer = [
        `ask: Q1? | x${dots}y | No`,
        `ask: Q2? | Foo${dots}[recommended] | Bar`,
        `ask: Q3? | Foo${dots}(Recommended${dots} | Bar`,
      ].join('\n');
      const start = performance.now();

      // Act
      const questions = models.turnReading.parseTurnReading(answer);

      // Assert
      expect(performance.now() - start).toBeLessThan(1000);
      expect(questions).toEqual([
        { text: 'Q1?', options: [`x${dots}y`, 'No'] },
        { text: 'Q2?', options: ['Foo', 'Bar'], recommended: 'Foo' },
        { text: 'Q3?', options: [`Foo${dots}(Recommended${dots.trimEnd()}`, 'Bar'] },
      ]);
    });

    it('reads wrapped answers with long runs of quotes, stars, backticks and end punctuation in linear time', () => {
      // Arrange
      const wraps = '"*`'.repeat(50_000);
      const ends = '?!.'.repeat(50_000);
      const answer = [
        `ask: Q1? | \`${wraps}Yes${wraps}${ends} (Recommended) | No`,
        `ask: Q2? | *${wraps}x${ends}${wraps}y | No`,
      ].join('\n');
      const start = performance.now();

      // Act
      const questions = models.turnReading.parseTurnReading(answer);

      // Assert
      expect(performance.now() - start).toBeLessThan(1000);
      expect(questions).toEqual([
        { text: 'Q1?', options: [`Yes${ends}`, 'No'], recommended: `Yes${ends}` },
        { text: 'Q2?', options: [`x${ends}${wraps}y`, 'No'] },
      ]);
    });

    it('recommends nothing when more than one answer is marked', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        [
          'ask: Q1? | [recommended] A | [recommended] B',
          'ask: Q2? | A (Recommended) | [recommended] B | C',
        ].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        { text: 'Q1?', options: ['A', 'B'] },
        { text: 'Q2?', options: ['A', 'B', 'C'] },
      ]);
    });

    it('counts answers that differ only in case as one, keeping the first, and recommends it when either is marked', () => {
      // Act
      const questions = models.turnReading.parseTurnReading(
        ['ask: Q1? | Yes | yes | No | NO', 'ask: Q2? | yes | [recommended] Yes | No'].join('\n'),
      );

      // Assert
      expect(questions).toEqual([
        { text: 'Q1?', options: ['Yes', 'No'] },
        { text: 'Q2?', options: ['yes', 'No'], recommended: 'yes' },
      ]);
    });

    it('keeps the recommended answer when it falls past the most the office shows', () => {
      // Arrange
      const options = Array.from({ length: MAX_OPTIONS + 1 }, (_, i) => `o${i}`).join(' | ');

      // Act
      const [question] = models.turnReading.parseTurnReading(
        `ask: Which? | ${options} | [recommended] last`,
      );

      // Assert
      expect(question).toEqual({
        text: 'Which?',
        options: [...Array.from({ length: MAX_OPTIONS - 1 }, (_, i) => `o${i}`), 'last'],
        recommended: 'last',
      });
    });

    it('recommends nothing for a quoted answer with no mark or tag', () => {
      // Act
      const [question] = models.turnReading.parseTurnReading('ask: Which? | "  "  "Foo"" | Bar');

      // Assert
      expect(question).toEqual({ text: 'Which?', options: ['Foo', 'Bar'] });
    });

    it('drops a mark on an empty answer', () => {
      // Act
      const [question] = models.turnReading.parseTurnReading('ask: Which? | A | [recommended] | B');

      // Assert
      expect(question).toEqual({ text: 'Which?', options: ['A', 'B'] });
    });

    it('reads nothing when the reply asks nothing', () => {
      // Act
      const questions = models.turnReading.parseTurnReading('none');

      // Assert
      expect(questions).toEqual([]);
    });

    it('keeps at most the questions and answers the office shows', () => {
      // Arrange
      const options = Array.from({ length: MAX_OPTIONS + 2 }, (_, i) => `o${i}`).join(' | ');
      const answer = Array.from(
        { length: MAX_QUESTIONS + 2 },
        (_, i) => `ask: Q${i}? | ${options}`,
      ).join('\n');

      // Act
      const questions = models.turnReading.parseTurnReading(answer);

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
      const reply = models.turnReading.lastReply([
        { kind: 'agent', id: '1', text: 'Before.', at: AT },
        { kind: 'user', id: '2', text: 'Go on', at: AT },
        { kind: 'agent', id: '3', text: ' Done the first part. ', at: AT },
        { kind: 'notice', id: '4', severity: 'info', text: 'office:x', at: AT },
        { kind: 'agent', id: '5', text: '  ', at: AT },
        { kind: 'agent', id: '6', text: 'Shall I go on?', at: AT },
      ]);
      const none = models.turnReading.lastReply([{ kind: 'user', id: '1', text: 'Hi', at: AT }]);

      // Assert
      expect({ reply, none }).toEqual({
        reply: 'Done the first part.\n\nShall I go on?',
        none: '',
      });
    });
  });
});
