import { anAgentType } from '../../../test/builders';
import { TestModels } from '../../../test/TestModels';
import { CARRY_ON_LEAD, SUB_TASK_SECTION } from './Teamwork';

const models = new TestModels();

const developer = anAgentType();
const tester = anAgentType({
  id: 'tester',
  title: 'Tester',
  description: 'Tester: writes and runs the tests.',
});
const reviewer = anAgentType({
  id: 'reviewer',
  title: 'Reviewer',
  description: 'Reviews pull requests.',
});

describe('Teamwork', () => {
  describe('who', () => {
    it('names a person with their type, or the type alone for nobody yet', () => {
      // Act
      const named = models.teamwork.who('Rui', 'Software Engineer');
      const nobody = models.teamwork.who(undefined, 'Software Engineer');

      // Assert
      expect({ named, nobody }).toEqual({
        named: 'Rui (Software Engineer)',
        nobody: 'a Software Engineer',
      });
    });
  });

  describe('briefs and reports', () => {
    it('writes the sub-task prompt and reads back who gave it', () => {
      // Act
      const prompt = models.teamwork.subTaskPrompt(
        '  Test the rounding\n\nIn src/vat.ts  ',
        'Rui (Software Engineer)',
        'Fix VAT',
      );

      // Assert
      expect({ prompt, origin: models.teamwork.originOf(prompt) }).toEqual({
        prompt:
          'Test the rounding\n\nIn src/vat.ts\n\nA sub-task from Rui (Software Engineer), part of the task "Fix VAT". When you ' +
          'finish, your last reply goes back to them: say what you did, what you found and anything left undone.',
        origin: { kind: 'brief', name: 'Rui (Software Engineer)' },
      });
    });

    describe('happy path', () => {
      it('puts the scenarios a colleague owns after the brief, and still reads who wrote it', () => {
        // Act
        const prompt = models.teamwork.subTaskPrompt(
          'Test the rounding',
          'Rui (Software Engineer)',
          'Fix VAT',
          '\n\nScenarios you own: check each.\n- scn-1 When a, then b',
        );

        // Assert
        expect({ prompt, origin: models.teamwork.originOf(prompt) }).toEqual({
          prompt:
            'Test the rounding\n\nScenarios you own: check each.\n- scn-1 When a, then b\n\nA sub-task from Rui (Software ' +
            'Engineer), part of the task "Fix VAT". When you finish, your last reply goes back to them: say what you did, ' +
            'what you found and anything left undone.',
          origin: { kind: 'brief', name: 'Rui (Software Engineer)' },
        });
      });
    });

    it('reads the nudge to share a task out that earlier offices sent as the office’s, not the user’s', () => {
      // Act
      const origin = models.teamwork.originOf(
        'You did this turn alone and gave nothing out, and the office has specialists do the parts of a task.',
      );

      // Assert
      expect(origin).toEqual({ kind: 'office' });
    });

    it('reads the office’s word to carry on after a restart as the office’s, not the user’s', () => {
      // Act
      const origins = [
        models.teamwork.originOf(CARRY_ON_LEAD),
        models.teamwork.originOf(
          'You were interrupted. Carry on with the task from where you left off.',
        ),
      ];

      // Assert
      expect(origins).toEqual([{ kind: 'office' }, { kind: 'office' }]);
    });

    it('writes a report with the reply, or says there was none, and reads back who sent it', () => {
      // Act
      const finished = models.teamwork.reportMessage('Ana (Tester)', 'Test it', '  All green.  ');
      const silent = models.teamwork.reportMessage('a Tester', 'Test it', '   ');
      const none = models.teamwork.reportMessage('a Tester', 'Test it', undefined);

      // Assert
      expect({
        finished,
        silent,
        none,
        from: [models.teamwork.originOf(finished), models.teamwork.originOf(silent)],
      }).toEqual({
        finished: 'Ana (Tester) finished the sub-task "Test it" and reports:\n\nAll green.',
        silent: 'a Tester ended the sub-task "Test it" without a reply.',
        none: 'a Tester ended the sub-task "Test it" without a reply.',
        from: [
          { kind: 'report', name: 'Ana (Tester)' },
          { kind: 'report', name: 'a Tester' },
        ],
      });
    });

    it('finds no colleague in a message of the user’s own', () => {
      // Act
      const origin = models.teamwork.originOf('Please also update the docs.');

      // Assert
      expect(origin).toBeUndefined();
    });
  });

  describe('separate tasks', () => {
    it('says who started a task and that it is the user’s own', () => {
      // Act
      const prompt = models.teamwork.startedPrompt(
        ' Fix item 12 ',
        'Rui (Software Engineer)',
        'Fix the backlog',
      );

      // Assert
      expect(prompt).toBe(
        'Fix item 12\n\nStarted by Rui (Software Engineer) from the task "Fix the backlog", which split the user\'s request into ' +
          "separate tasks. This task is the user's own: report to the user when you finish.",
      );
    });

    it('asks the coordinator to start one task per item and do none of them', () => {
      // Act
      const prompt = models.teamwork.coordinatorPrompt(' Fix the open bugs ', 'bug.');

      // Assert
      expect(prompt.split('\n').slice(0, 3)).toEqual([
        'Fix the open bugs',
        '',
        'The office read this request as several separate tasks, one for each bug. Start them; do not do them:',
      ]);
      expect(prompt).toContain('colleagues_start_task');
      expect(prompt.endsWith('Only one item → start nothing, and do the work yourself.')).toBe(
        true,
      );
    });

    it('tells a restarted lead that colleagues carry on', () => {
      // Assert
      expect(CARRY_ON_LEAD).toContain('Your colleagues carry on with their sub-tasks too');
    });
  });

  describe('instructions', () => {
    it('lists the other agent types, without a title the description repeats', () => {
      // Act
      const section = models.teamwork.colleaguesSection(developer, [
        tester,
        developer,
        reviewer,
        { ...tester, id: 'task-1', title: 'Skills', temporary: true },
      ]);

      // Assert
      expect(section!.split('\n').slice(0, 4)).toEqual([
        '## Your colleagues',
        'You lead this task. Colleagues of other agent types work next to you:',
        '- reviewer (Reviewer): Reviews pull requests.',
        '- tester (Tester): writes and runs the tests.',
      ]);
    });

    it('has the lead size the task first, and start a large or unclear one with the requirements from the type most specialised in them', () => {
      // Arrange
      const owner = anAgentType({
        id: 'owner',
        title: 'Owner',
        description: 'Writes acceptance criteria.',
      });
      const analyst = anAgentType({
        id: 'analyst',
        title: 'Business analyst',
        description: 'Analyses.',
      });
      const writer = anAgentType({
        id: 'writer',
        title: 'Writer',
        description: 'Writes the requirements.',
      });
      const ruleOf = (own: typeof developer, types: (typeof developer)[]) =>
        models.teamwork
          .colleaguesSection(own, types)!
          .split('\n')
          .find((line) => line.startsWith('- A large or unclear request'));

      // Act
      const rules = [
        ruleOf(developer, [developer, tester, owner, writer, analyst]),
        ruleOf(developer, [developer, owner, writer]),
        ruleOf(analyst, [developer, analyst]),
        ruleOf(developer, [developer, tester, { ...analyst, temporary: true }]),
      ];

      // Assert
      const what =
        'the goal, who it is for, acceptance criteria that can be tested, what is out of scope and the open questions';
      expect({
        rules,
        small: models.teamwork
          .colleaguesSection(developer, [developer, tester])!
          .includes('Size the task first. One person can build it in one sitting'),
      }).toEqual({
        rules: [
          `- A large or unclear request → start with the requirements: before any other part, give analyst (Business analyst) a sub-task to write them (${what}), and build every other part on their report.`,
          `- A large or unclear request → start with the requirements: before any other part, give writer (Writer) a sub-task to write them (${what}), and build every other part on their report.`,
          `- A large or unclear request → start with the requirements: write them yourself first (${what}), then give the parts out.`,
          `- A large or unclear request → start with the requirements: write them yourself first (${what}), then give the parts out.`,
        ],
        small: true,
      });
    });

    it('spells out to a lead how to size, share, check and staff a task', () => {
      // Act
      const section = models.teamwork.colleaguesSection(developer, [developer, tester])!;

      // Assert
      const wordings = [
        'do it yourself, start to finish: a question, a look, a fix, a small feature, or a new self-contained piece such ' +
          'as a script, page or single-file app.',
        'independent parts (send them to several colleagues at once)',
        'to the agent type most specialised for it',
        'check a small or self-contained one yourself (run it, and its tests when it has them).',
        'Unsure who works here → call colleagues_list first.',
        'start each with colleagues_start_task, never with colleagues_delegate',
      ];
      expect(wordings.filter((wording) => !section.includes(wording))).toEqual([]);
    });

    it('leaves a hidden type out of the colleagues and out of the requirements', () => {
      // Arrange
      const director = anAgentType({
        id: 'floor-director',
        title: 'Business analyst director',
        description: 'Writes the requirements.',
        hidden: true,
      });

      // Act
      const section = models.teamwork.colleaguesSection(developer, [developer, tester, director]);
      const picked = models.teamwork.requirementsType([director]);

      // Assert
      expect({ listed: section!.includes('floor-director'), picked }).toEqual({
        listed: false,
        picked: undefined,
      });
    });

    it('picks the requirements type by name first, ties by id', () => {
      // Act
      const picked = models.teamwork.requirementsType([
        anAgentType({ id: 'po-b', title: 'Product owner' }),
        anAgentType({ id: 'po-a', title: 'Product owner' }),
        anAgentType({ id: 'dev', title: 'Software Engineer', description: 'Builds.' }),
      ]);

      // Assert
      expect(picked?.id).toBe('po-a');
    });

    it('keeps hand-offs few when the office asks for it, and the reports come back together', () => {
      // Act
      const section = models.teamwork.colleaguesSection(developer, [developer, tester], 'lean');

      // Assert
      expect({
        start: section!.split('\n').slice(0, 3),
        rules: [
          section!.includes(
            'Never give out a check of your own result, or a part you could do yourself, to go faster.',
          ),
          section!.includes(
            'the reports come back together, in one message, once every sub-task has ended',
          ),
          section!.includes('colleagues_start_task'),
        ],
      }).toEqual({
        start: [
          '## Your colleagues',
          'The task you were given is yours: do it yourself as far as your agent type can. The office keeps hand-offs few, ' +
            'because every report has you read the whole task again. Colleagues of other agent types work next to you:',
          '- tester (Tester): writes and runs the tests.',
        ],
        rules: [true, true, true],
      });
    });

    it('tells a person who works alone that nothing goes to colleagues, but that a split request still starts tasks', () => {
      // Act
      const section = models.teamwork.colleaguesSection(developer, [developer, tester], 'alone');

      // Assert
      expect({
        heading: section!.split('\n')[0],
        colleagues: section!.includes('tester (Tester)'),
        refuses: section!.includes('colleagues_delegate refuses'),
        split: section!.includes('start each with colleagues_start_task'),
      }).toEqual({ heading: '## Working alone', colleagues: false, refuses: true, split: true });
    });

    it('has no section for working alone when no other type exists', () => {
      // Act
      const section = models.teamwork.colleaguesSection(developer, [developer], 'alone');

      // Assert
      expect(section).toBeUndefined();
    });

    it('has no colleagues section when no other type exists', () => {
      // Act
      const section = models.teamwork.colleaguesSection(developer, [developer]);

      // Assert
      expect(section).toBeUndefined();
    });

    it('tells a sub-task it cannot give work out', () => {
      // Assert
      expect(SUB_TASK_SECTION).toContain('You cannot delegate or start tasks');
    });
  });

  describe('receipts', () => {
    it('describes each way a delegation went', () => {
      // Act
      const assigned = models.teamwork.describeDelegation({
        outcome: 'assigned',
        staffName: 'Ana',
        typeTitle: 'Tester',
        department: 'QA',
      });
      const hired = models.teamwork.describeDelegation({
        outcome: 'hired',
        staffName: 'Ana',
        typeTitle: 'Tester',
      });
      const queued = models.teamwork.describeDelegation({ outcome: 'queued', typeTitle: 'Tester' });

      // Assert
      expect([assigned, hired, queued].map((text) => text.split('. It works')[0])).toEqual([
        'Delegated: Ana (Tester) in QA has started on the sub-task',
        'Delegated: the office hired Ana (Tester), who has started on the sub-task',
        'Delegated: the sub-task waits in the queue for a Tester, until the office has room',
      ]);
    });

    it('says the reports come back together when the office keeps hand-offs few', () => {
      // Act
      const text = models.teamwork.describeDelegation(
        { outcome: 'assigned', staffName: 'Ana', typeTitle: 'Tester' },
        true,
      );

      // Assert
      expect(text).toContain(
        'The reports of all your sub-tasks come back to you together, in one message',
      );
    });

    it('describes each way a separate task started', () => {
      // Act
      const texts = (['assigned', 'hired', 'queued'] as const).map((outcome) =>
        models.teamwork.describeStarted('Fix item 12', outcome, 'Ana (Software Engineer)'),
      );

      // Assert
      expect(texts.map((text) => text.split('. It is')[0])).toEqual([
        'Started "Fix item 12": Ana (Software Engineer) has started on it',
        'Started "Fix item 12": the office hired Ana (Software Engineer), who has started on it',
        'Started "Fix item 12": it waits in the office\'s queue for Ana (Software Engineer)',
      ]);
    });
  });
});
