import {
  MAX_STARTER_HIRES,
  MAX_STARTER_NOTES,
  MAX_STARTER_REQUIREMENTS,
} from '@cubo/contract/kernel/Interview';
import {
  CAPABILITY_NAME_MAX,
  REQUIREMENT_STATEMENT_MAX,
  REQUIREMENT_TITLE_MAX,
  SCENARIO_PART_MAX,
} from '@cubo/contract/kernel/Spec';
import { anAgentType } from '../../../test/builders';
import { TestModels } from '../../../test/TestModels';
import { MAX_QUESTIONS, MAX_READ_FILES, READ_CHARS } from './Interview';
import { OracleFailure } from './OracleFailure';

const models = new TestModels();

const developer = anAgentType({
  id: 'software-engineer',
  title: 'Software Engineer',
  description: 'Builds things',
});
const tester = anAgentType({ id: 't-1', title: 'Tester', description: 'Tests things' });
const types = [tester, developer];

describe('Interview', () => {
  describe('surveyOf', () => {
    it('counts the files, names what is at the top and the most common kinds', () => {
      // Act
      const survey = models.interview.surveyOf(
        ['README.md', 'Makefile', 'src/a.ts', 'src/b.ts', 'src/lib/c.ts', 'docs/x.md', 'LICENSE'],
        false,
      );

      // Assert
      expect(survey).toBe(
        [
          'The folder holds 7 files.',
          'At its top: README.md, Makefile, src/, docs/, LICENSE.',
          'The most common files: .ts (3), .md (2), LICENSE (1), Makefile (1).',
        ].join('\n'),
      );
    });

    it('says when there are more files than it looked through, and when the folder is empty', () => {
      // Act
      const more = models.interview.surveyOf(['a.ts'], true);
      const empty = models.interview.surveyOf([], false);

      // Assert
      expect({ more: more.split('\n')[0], empty }).toEqual({
        more: 'The folder holds more than 1 files.',
        empty: 'The folder is empty.',
      });
    });
  });

  it('reads what the project says about itself first, then how it is built, then its documents, a few at most', () => {
    // Act
    const read = models.interview.filesToRead([
      'go.mod',
      'NOTES.md',
      'README.md',
      'App.csproj',
      'docs/guide.md',
      'docs/deep/more.md',
      'src/README.md',
      'CONTRIBUTING.md',
      'AGENTS.md',
      'doc/one.txt',
    ]);

    // Assert
    expect(read).toEqual([
      'README.md',
      'AGENTS.md',
      'CONTRIBUTING.md',
      'go.mod',
      'App.csproj',
      'NOTES.md',
    ]);
    expect(read).toHaveLength(MAX_READ_FILES);
  });

  describe('readingInstruction', () => {
    it('gives the survey and the files, clipped, and asks for what it found and its questions', () => {
      // Act
      const instruction = models.interview.readingInstruction({
        floorName: 'shop',
        survey: 'The folder holds 2 files.',
        files: [{ path: 'README.md', text: 'x'.repeat(READ_CHARS + 5) }],
      });

      // Assert
      expect({
        opens: instruction.startsWith(
          'A new floor of an office of coding agents works in the folder "shop".',
        ),
        survey: instruction.includes(
          'The folder holds 2 files.\nFiles from the folder:\n=== README.md ===\n',
        ),
        clipped: instruction.includes(`${'x'.repeat(READ_CHARS)}…`),
        asks: instruction.includes(`(two or ${MAX_QUESTIONS} lines)`),
      }).toEqual({ opens: true, survey: true, clipped: true, asks: true });
    });

    it('says when there is nothing to read', () => {
      // Act
      const instruction = models.interview.readingInstruction({
        floorName: 'new',
        survey: 'The folder is empty.',
        files: [],
      });

      // Assert
      expect(instruction).toContain('There is nothing in the folder to read.');
    });
  });

  describe('parseReading', () => {
    it('reads what it found and its questions, a few at most', () => {
      // Act
      const [reading] = models.interview.parseReading(
        [
          '**found:** A shop in TypeScript, tested with vitest.',
          '- question: Who uses it?',
          'question: ',
          'question: "Is it live?"',
          'question: What hurts most?',
          'question: One more?',
          'something else',
        ].join('\n'),
        ['README.md'],
      );

      // Assert
      expect(reading).toEqual({
        found: 'A shop in TypeScript, tested with vitest.',
        read: ['README.md'],
        questions: ['Who uses it?', 'Is it live?', 'What hurts most?'],
      });
    });

    it('fails when the model did not say what it found', () => {
      // Act
      const [, failure] = models.interview.parseReading('question: Who?', []);

      // Assert
      expect(failure).toEqual(new OracleFailure('the model did not say what it found'));
    });
  });

  describe('interviewPresetOf', () => {
    it('starts from the office’s run mode but never below balanced', () => {
      // Act
      const presets = (['yolo', 'streamlined', 'manual', 'plan'] as const).map((runMode) =>
        models.interview.interviewPresetOf(runMode),
      );

      // Assert
      expect(presets).toEqual(['autopilot', 'balanced', 'balanced', 'balanced']);
    });
  });

  describe('proposalInstruction', () => {
    it('gives what was found, the answers given, the types by name and the presets, and asks for the team', () => {
      // Act
      const instruction = models.interview.proposalInstruction({
        floorName: 'shop',
        found: 'A shop.',
        answers: [
          { question: 'Who uses it?', answer: 'Our clients' },
          { question: 'Is it live?', answer: '  ' },
        ],
        types,
      });

      // Assert
      expect({
        found: instruction.includes(
          'What the office found there:\nA shop.\nThe user answered:\n- Who uses it? → Our clients\nThe office’s agent types:',
        ),
        types: instruction.includes('- software-engineer: Builds things\n- tester: Tests things'),
        presets: instruction.includes('- careful: people read freely'),
        unanswered: instruction.includes('Is it live?'),
        format: instruction.includes(
          'hire: <agent type name from the list> | <department name> | <why, in one line>',
        ),
        notes: instruction.includes('note: <convention, gotcha, decision or link> |'),
        spec: instruction.includes(
          'spec: <capability name> | <requirement title> | <what it must do, in one sentence> | <when this ' +
            `happens> | <then this is true> (up to ${MAX_STARTER_REQUIREMENTS} lines;`,
        ),
      }).toEqual({
        found: true,
        types: true,
        presets: true,
        unanswered: false,
        format: true,
        notes: true,
        spec: true,
      });
    });

    it('lists the playbooks the first task may follow, and leaves the line out when there are none', () => {
      // Act
      const withPlaybooks = models.interview.proposalInstruction({
        floorName: 'shop',
        found: 'A shop.',
        answers: [],
        types,
        playbooks: [{ id: 'quick', title: 'Quick fix', description: 'Small changes.' }],
      });
      const without = models.interview.proposalInstruction({
        floorName: 'shop',
        found: 'A shop.',
        answers: [],
        types,
        playbooks: [],
      });

      // Assert
      expect({
        line: withPlaybooks.includes('playbook: <playbook name from the list below> |'),
        listed: withPlaybooks.includes('- Quick fix: Small changes.'),
        without: without.includes('playbook:'),
      }).toEqual({ line: true, listed: true, without: false });
    });

    it('tells the model how freely the office works, balanced when it is not said', () => {
      // Act
      const onAutopilot = models.interview.proposalInstruction({
        floorName: 'shop',
        found: 'A shop.',
        answers: [],
        types,
        officePreset: 'autopilot',
      });
      const unsaid = models.interview.proposalInstruction({
        floorName: 'shop',
        found: 'A shop.',
        answers: [],
        types,
      });

      // Assert
      expect({
        onAutopilot: onAutopilot.includes(
          'The office runs on autopilot unless a floor says otherwise; propose autopilot',
        ),
        unsaid: unsaid.includes(
          'The office runs on balanced unless a floor says otherwise; propose balanced',
        ),
      }).toEqual({ onAutopilot: true, unsaid: true });
    });

    it('says when the user answered none of the questions', () => {
      // Act
      const instruction = models.interview.proposalInstruction({
        floorName: 'shop',
        found: 'A shop.',
        answers: [],
        types: [developer],
      });

      // Assert
      expect(instruction).toContain('The user answered none of the questions.');
    });
  });

  describe('parseProposal', () => {
    it('reads the hires of known types, the autonomy, the loop, the first task and the notes', () => {
      // Act
      const [team] = models.interview.parseProposal(
        [
          '- hire: software-engineer | Build | Writes the features',
          'hire: tester | | Keeps it working',
          'hire: designer | Look | No such type',
          'autonomy: Careful | It is live',
          'loop: 5000 | Check new issues | Issues come daily',
          'loop: 10 | A second loop | ignored',
          'task: | Add tests to the cart | Nothing covers it',
          'task: Second | ignored | ignored',
          'note: Gotcha | Run the stub server first.',
          'note: rumour | Not a kind',
          'note: link |',
          `note: decision | ${'x'.repeat(700)}`,
        ].join('\n'),
        types,
      );

      // Assert
      expect(team).toEqual({
        hires: [
          { agentTypeId: 'software-engineer', department: 'Build', reason: 'Writes the features' },
          { agentTypeId: 't-1', department: 'Tester', reason: 'Keeps it working' },
        ],
        autonomy: { preset: 'careful', reason: 'It is live' },
        loop: { instruction: 'Check new issues', everyMinutes: 1440, reason: 'Issues come daily' },
        firstTask: {
          title: 'Add tests to the cart',
          prompt: 'Add tests to the cart',
          reason: 'Nothing covers it',
        },
        notes: [
          { kind: 'gotcha', text: 'Run the stub server first.' },
          { kind: 'decision', text: 'x'.repeat(600) },
        ],
      });
    });

    it('keeps the balanced preset, no loop and no task when the lines miss their parts, and a few people at most', () => {
      // Act
      const [team] = models.interview.parseProposal(
        [
          ...Array.from(
            { length: MAX_STARTER_HIRES + 2 },
            () => `hire: software-engineer | ${'d'.repeat(50)}`,
          ),
          'autonomy: reckless',
          'loop: 0 | Too often',
          'loop: 5',
          'task: Title only',
          ...Array.from(
            { length: MAX_STARTER_NOTES + 1 },
            (_, index) => `note: link | Doc ${index}`,
          ),
          'note:',
        ].join('\n'),
        types,
      );

      // Assert
      expect({
        hires: team?.hires.length,
        department: team?.hires[0]?.department.length,
        reason: team?.hires[0]?.reason,
        autonomy: team?.autonomy,
        loop: team?.loop,
        task: team?.firstTask,
        notes: team?.notes?.length,
      }).toEqual({
        hires: MAX_STARTER_HIRES,
        department: 40,
        reason: '',
        autonomy: { preset: 'balanced', reason: '' },
        loop: undefined,
        task: undefined,
        notes: MAX_STARTER_NOTES,
      });
    });

    it('falls back to the office’s preset when the autonomy line is missing or unknown', () => {
      // Act
      const [missing] = models.interview.parseProposal(
        'hire: software-engineer | Build',
        types,
        [],
        'autopilot',
      );
      const [unknown] = models.interview.parseProposal(
        'hire: software-engineer | Build\nautonomy: reckless',
        types,
        [],
        'careful',
      );

      // Assert
      expect({ missing: missing?.autonomy, unknown: unknown?.autonomy }).toEqual({
        missing: { preset: 'autopilot', reason: '' },
        unknown: { preset: 'careful', reason: '' },
      });
    });

    it('gives the first task the playbook named by name or id, ignoring an unknown one or one without a task', () => {
      // Arrange
      const playbooks = [{ id: 'quick', title: 'Quick fix', description: 'Small changes.' }];

      // Act
      const [byName] = models.interview.parseProposal(
        'playbook: quick FIX | Small\nplaybook: QUICK\ntask: Go | Do it',
        types,
        playbooks,
      );
      const [byId] = models.interview.parseProposal(
        'task: Go | Do it\nplaybook: Quick',
        types,
        playbooks,
      );
      const [unknown] = models.interview.parseProposal(
        'task: Go | Do it\nplaybook: Big bang',
        types,
        playbooks,
      );
      const [noTask] = models.interview.parseProposal(
        'hire: software-engineer | Build\nplaybook: quick',
        types,
        playbooks,
      );

      // Assert
      expect([
        byName?.firstTask?.playbookId,
        byId?.firstTask?.playbookId,
        unknown?.firstTask,
        noTask?.firstTask,
      ]).toEqual(['quick', 'quick', { title: 'Go', prompt: 'Do it', reason: '' }, undefined]);
    });

    describe('happy path', () => {
      it('reads the first spec’s requirements, leaving out lines that miss a part or run over a limit', () => {
        // Act
        const [team] = models.interview.parseProposal(
          [
            'task: Start | Write the README',
            '- spec: Checkout | Pay by card | The shop takes card payments. | a client pays by card | the order is paid',
            'spec: Checkout | Refund | The shop refunds. | a client asks for a refund |',
            'SPEC: Catalogue | Search | Clients find products by name. | a client searches for mugs | mugs are listed',
            `spec: ${'c'.repeat(CAPABILITY_NAME_MAX + 1)} | Title | Statement. | when | then`,
            `spec: Checkout | ${'t'.repeat(REQUIREMENT_TITLE_MAX + 1)} | Statement. | when | then`,
            `spec: Checkout | Title | ${'s'.repeat(REQUIREMENT_STATEMENT_MAX + 1)} | when | then`,
            `spec: Checkout | Title | Statement. | ${'w'.repeat(SCENARIO_PART_MAX + 1)} | then`,
            `spec: Checkout | Title | Statement. | when | ${'t'.repeat(SCENARIO_PART_MAX + 1)}`,
            'spec:',
          ].join('\n'),
          types,
        );

        // Assert
        expect(team?.spec).toEqual([
          {
            capability: 'Checkout',
            title: 'Pay by card',
            statement: 'The shop takes card payments.',
            when: 'a client pays by card',
            then: 'the order is paid',
          },
          {
            capability: 'Catalogue',
            title: 'Search',
            statement: 'Clients find products by name.',
            when: 'a client searches for mugs',
            then: 'mugs are listed',
          },
        ]);
      });

      it('reads a few requirements at most, and none when the proposal has no spec lines', () => {
        // Act
        const [many] = models.interview.parseProposal(
          [
            'task: Start | Write the README',
            ...Array.from(
              { length: MAX_STARTER_REQUIREMENTS + 2 },
              (_, index) => `spec: Checkout | Rule ${index} | It holds. | it runs | it holds`,
            ),
          ].join('\n'),
          types,
        );
        const [none] = models.interview.parseProposal('task: Start | Write the README', types);

        // Assert
        expect({ many: many?.spec?.length, none: none && 'spec' in none }).toEqual({
          many: MAX_STARTER_REQUIREMENTS,
          none: false,
        });
      });
    });

    describe('error handling', () => {
      it('leaves out a spec line with more parts than five', () => {
        // Act
        const [team] = models.interview.parseProposal(
          [
            'task: Start | Write the README',
            'spec: Checkout | Pay | Takes cards. | a client pays | it is paid | and more',
          ].join('\n'),
          types,
        );

        // Assert
        expect(team?.spec).toBeUndefined();
      });
    });

    it('reads a proposal with only a first task, and fails when it proposes nobody and nothing to do', () => {
      // Act
      const [onlyTask] = models.interview.parseProposal('task: Start | Write the README', types);
      const [, failure] = models.interview.parseProposal('autonomy: careful', types);

      // Assert
      expect({ hires: onlyTask?.hires, task: onlyTask?.firstTask?.title, failure }).toEqual({
        hires: [],
        task: 'Start',
        failure: new OracleFailure('the model proposed no team'),
      });
    });
  });

  describe('specDraftsOf', () => {
    describe('happy path', () => {
      it('groups the requirements switched on by capability, in any case, keeping the order they came in', () => {
        // Act
        const drafts = models.interview.specDraftsOf([
          { capability: 'Checkout', title: 'Pay', statement: 'Takes cards.', when: 'a', then: 'b' },
          { capability: 'Catalogue', title: 'Search', statement: 'Finds.', when: 'c', then: 'd' },
          {
            capability: 'Checkout',
            title: 'Off',
            statement: 'No.',
            when: 'e',
            then: 'f',
            on: false,
          },
          {
            capability: ' checkout ',
            title: 'Refund',
            statement: 'Refunds.',
            when: 'g',
            then: 'h',
            on: true,
          },
        ]);

        // Assert
        expect(drafts).toEqual([
          {
            name: 'Checkout',
            description: '',
            requirements: [
              { title: 'Pay', statement: 'Takes cards.', scenarios: [{ when: 'a', then: 'b' }] },
              { title: 'Refund', statement: 'Refunds.', scenarios: [{ when: 'g', then: 'h' }] },
            ],
          },
          {
            name: 'Catalogue',
            description: '',
            requirements: [
              { title: 'Search', statement: 'Finds.', scenarios: [{ when: 'c', then: 'd' }] },
            ],
          },
        ]);
      });
    });
  });
});
