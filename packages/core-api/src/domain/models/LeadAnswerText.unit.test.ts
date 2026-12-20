import { TestModels } from '../../../test/TestModels';
import { LEAD_READS_CHARS, LEAD_ROLE, type LeadQuestion } from './LeadAnswer';

const models = new TestModels();

const QUESTION: LeadQuestion = {
  lead: { name: 'Marta' },
  floorName: 'orders-api',
  person: { name: 'Ada', type: 'Software Engineer' },
  task: { title: 'Fix the VAT rounding', prompt: 'Round VAT half up on every invoice line.' },
  reply: 'Done the rounding.\n\nShall I round per line or per invoice?',
  questions: [{ text: 'Round per line or per invoice?', options: ['Per line', 'Per invoice'] }],
  instructions: [],
  asking: 'Fix the VAT rounding [working] (Ada, Software Engineer)\nGoal: Round VAT half up.',
  floor: 'Add the export [working] (Rui, Reviewer)\nGoal: CSV of invoices.',
  spec: '',
  intended: '',
};

const SPEC_INDEX =
  "[Floor spec: what this floor's product does — read a capability with spec_read]\n" +
  '- Invoicing: Billing customers. (3 requirements)\n\n';

describe('LeadAnswerText', () => {
  describe('leadAnswerInstruction', () => {
    it('asks the lead about a person’s questions, with the task, the reply and what the seat may do', () => {
      // Act
      const instruction = models.leadAnswerText.leadAnswerInstruction(QUESTION);

      // Assert
      expect({
        role: instruction.startsWith(
          `You are Marta, the lead of the floor "orders-api". ${LEAD_ROLE}`,
        ),
        person: instruction.includes(
          'Ada, a Software Engineer on your floor, works on the task "Fix the VAT rounding":',
        ),
        prompt: instruction.includes('Round VAT half up on every invoice line.'),
        questions: instruction.includes(
          'Their last turn ended asking:\n1. Round per line or per invoice?',
        ),
        reply: instruction.includes('Shall I round per line or per invoice?'),
        brief: instruction.includes('Your own way of working'),
        rules: instruction.includes("The floor's instructions"),
        format: instruction.includes(
          '"answer: <number> | <your short answer>" or "pass: <number>"',
        ),
      }).toEqual({
        role: true,
        person: true,
        prompt: true,
        questions: true,
        reply: true,
        brief: false,
        rules: false,
        format: true,
      });
    });

    it('brings the lead’s own way of working and the floor’s instructions, and reads the end of a long reply', () => {
      // Arrange
      const reply = `${'a'.repeat(LEAD_READS_CHARS)}THE END`;

      // Act
      const instruction = models.leadAnswerText.leadAnswerInstruction({
        ...QUESTION,
        lead: { name: 'Marta', instructions: 'Keep changes small.' },
        reply,
        instructions: ['Write tests first.', 'Speak Portuguese.'],
      });

      // Assert
      expect({
        brief: instruction.includes('Your own way of working:\nKeep changes small.'),
        rules: instruction.includes(
          "The floor's instructions:\n- Write tests first.\n- Speak Portuguese.",
        ),
        end: instruction.includes(`…${'a'.repeat(LEAD_READS_CHARS - 'THE END'.length)}THE END`),
      }).toEqual({ brief: true, rules: true, end: true });
    });

    it('tells what the floor is doing, the asking task first, and to pass what only the user knows', () => {
      // Act
      const instruction = models.leadAnswerText.leadAnswerInstruction(QUESTION);

      // Assert
      expect({
        heading: instruction.includes('What the floor is doing:'),
        asking: instruction.includes(
          'The task asking:\nFix the VAT rounding [working] (Ada, Software Engineer)',
        ),
        others: instruction.includes(
          'The floor’s other tasks:\nAdd the export [working] (Rui, Reviewer)',
        ),
        preferences: instruction.includes('the user’s own preferences or facts'),
      }).toEqual({ heading: true, asking: true, others: true, preferences: true });
    });

    it('leaves out the other tasks when the floor has none', () => {
      // Act
      const instruction = models.leadAnswerText.leadAnswerInstruction({ ...QUESTION, floor: '' });

      // Assert
      expect(instruction.includes('The floor’s other tasks')).toBe(false);
    });

    it('leaves out a way of working that is only spaces', () => {
      // Act
      const instruction = models.leadAnswerText.leadAnswerInstruction({
        ...QUESTION,
        lead: { name: 'Marta', instructions: '  ' },
      });

      // Assert
      expect(instruction.includes('Your own way of working')).toBe(false);
    });

    describe('happy path', () => {
      it("tells what the floor's product does with its spec's index, before what the floor is doing", () => {
        // Act
        const instruction = models.leadAnswerText.leadAnswerInstruction({
          ...QUESTION,
          spec: SPEC_INDEX,
        });

        // Assert
        expect(instruction).toContain(
          "What the floor's product does:\n" +
            "[Floor spec: what this floor's product does — read a capability with spec_read]\n" +
            '- Invoicing: Billing customers. (3 requirements)\n' +
            'What the floor is doing:',
        );
      });

      it("leaves out what the floor's product does when the floor keeps no spec", () => {
        // Act
        const instruction = models.leadAnswerText.leadAnswerInstruction(QUESTION);

        // Assert
        expect(instruction).not.toContain("What the floor's product does");
      });

      it('tells what the asking task intends to change in the spec, before what the floor is doing', () => {
        // Act
        const instruction = models.leadAnswerText.leadAnswerInstruction({
          ...QUESTION,
          intended:
            '~ req-1 Round per line\n  scn-1 When a line is billed, then VAT is rounded [unmarked]\n',
        });

        // Assert
        expect(instruction).toContain(
          'What this task intends to change in the spec:\n' +
            '~ req-1 Round per line\n' +
            '  scn-1 When a line is billed, then VAT is rounded [unmarked]\n' +
            'What the floor is doing:',
        );
      });

      it('leaves out the intended change when the task has none', () => {
        // Act
        const instruction = models.leadAnswerText.leadAnswerInstruction(QUESTION);

        // Assert
        expect(instruction).not.toContain('intends to change in the spec');
      });
    });
  });

  describe('parseLeadAnswer', () => {
    it('reads an answer per question, a pass as the user’s, and the first rule it proposes', () => {
      // Arrange
      const answer = [
        'answer: 1 | "Per line, as the floor does"',
        'pass: 2',
        'ANSWER: 3 | a | b',
        'answer: 9 | out of range',
        'answer: x | not a number',
        'answer: 2 |   ',
        'rule: `Round VAT per line on every task.`',
        'rule: a second rule',
        'something else',
      ].join('\n');

      // Act
      const read = models.leadAnswerText.parseLeadAnswer(answer, 3);

      // Assert
      expect(read).toEqual({
        answers: ['Per line, as the floor does', undefined, 'a | b'],
        rule: {
          title: 'Round VAT per line on every task.',
          text: 'Round VAT per line on every task.',
        },
      });
    });

    it('clips a long rule’s title, and skips an empty rule', () => {
      // Arrange
      const long = 'Always '.repeat(20).trim();

      // Act
      const empty = models.leadAnswerText.parseLeadAnswer('rule: ""', 1);
      const clipped = models.leadAnswerText.parseLeadAnswer(`rule: ${long}`, 1);

      // Assert
      expect({ empty, title: clipped.rule?.title.length, text: clipped.rule?.text }).toEqual({
        empty: { answers: [undefined] },
        title: 61,
        text: long,
      });
    });
  });

  it('writes the lead’s answers to the person, one under each question', () => {
    // Act
    const message = models.leadAnswerText.leadAnswerMessage(
      'Marta',
      [
        { text: 'Per line or per invoice?', options: [] },
        { text: 'Update the docs?', options: [] },
      ],
      ['Per line', 'Yes'],
    );

    // Assert
    expect(message).toBe(
      '[Marta, the floor lead, answers your questions]\n1. Per line or per invoice?\n   → Per line\n2. Update the docs?\n   → Yes',
    );
  });

  it('puts the lead’s suggestion first among a question’s quick answers, within the most it may have', () => {
    // Arrange
    const questions = [
      { text: 'Which way?', options: ['Per line', 'Per invoice', 'Per order'] },
      { text: 'Update the docs?', options: [] },
      { text: 'Which branch?', options: ['main', 'develop'] },
    ];

    // Act
    const suggested = models.leadAnswerText.withSuggestions(
      questions,
      ['Per invoice', undefined, 'release'],
      2,
    );

    // Assert
    expect(suggested).toEqual([
      { text: 'Which way?', options: ['Per invoice', 'Per line'] },
      { text: 'Update the docs?', options: [] },
      { text: 'Which branch?', options: ['release', 'main'] },
    ]);
  });

  it('keeps the agent’s recommendation beside the lead’s suggestion, within the most a question may have', () => {
    // Arrange
    const questions = [
      {
        text: 'Which way?',
        options: ['Per line', 'Per invoice', 'Per order'],
        recommended: 'Per order',
      },
      { text: 'Which branch?', options: ['main', 'develop'], recommended: 'main' },
      { text: 'Which tag?', options: ['v1', 'v2'], recommended: 'v2' },
    ];

    // Act
    const suggested = models.leadAnswerText.withSuggestions(
      questions,
      ['Per invoice', 'main', undefined],
      2,
    );

    // Assert
    expect(suggested).toEqual([
      { text: 'Which way?', options: ['Per invoice', 'Per order'], recommended: 'Per order' },
      { text: 'Which branch?', options: ['main', 'develop'], recommended: 'main' },
      { text: 'Which tag?', options: ['v1', 'v2'], recommended: 'v2' },
    ]);
  });

  it('opens the triage question as the lead', () => {
    // Act
    const preface = models.leadAnswerText.leadTriagePreface('Marta', 'orders-api');

    // Assert
    expect(preface).toBe(
      'You are Marta, the lead of the floor "orders-api", and you hand out its work. ',
    );
  });
});
