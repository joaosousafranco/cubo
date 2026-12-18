import { anAgentType } from '../../../test/builders';
import { TestModels } from '../../../test/TestModels';
import { OracleFailure } from './OracleFailure';
import { MAX_LEADS } from './Triage';

const models = new TestModels();

const developer = anAgentType({
  id: 'software-engineer',
  title: 'Software Engineer',
  description: 'Builds things',
});
const reviewer = anAgentType({
  id: 'reviewer',
  title: 'Code reviewer',
  description: 'Reviews changes',
});
const writer = anAgentType({ id: 'w-123', title: 'Technical writer', description: 'Writes docs' });
const types = [developer, reviewer, writer];
const productOwner = anAgentType({
  id: 'product-owner',
  title: 'Product owner',
  description: 'Owns the backlog',
});
const analyst = anAgentType({
  id: 'business-analyst',
  title: 'Business analyst',
  description: 'Writes requirements',
});
const SHARED = { shared: true } as const;

describe('Triage', () => {
  describe('plannerOf', () => {
    it.each([
      [
        'a product owner over a business analyst',
        [analyst, developer, productOwner],
        'product-owner',
      ],
      [
        'a business analyst over a plain analyst',
        [anAgentType({ id: 'z', title: 'Analyst' }), analyst],
        'business-analyst',
      ],
      [
        'a type for requirements, by its id',
        [anAgentType({ id: 'requirements', title: 'Specs' })],
        'requirements',
      ],
      [
        'the first by id of equal ones',
        [anAgentType({ id: 'b', title: 'Analyst' }), anAgentType({ id: 'a', title: 'Analista' })],
        'a',
      ],
    ])('picks %s', (_, listed, expected) => {
      // Act
      const planner = models.triage.plannerOf(listed);

      // Assert
      expect(planner?.id).toBe(expected);
    });

    it('finds none when no type plans work, whatever their descriptions say', () => {
      // Act
      const planner = models.triage.plannerOf([
        anAgentType({
          id: 'dev',
          title: 'Software Engineer',
          description: 'Implements requirements',
        }),
      ]);

      // Assert
      expect(planner).toBeUndefined();
    });
  });

  describe('triageInstruction', () => {
    it('lists the types by name with their work, asks for the three lines and gives the task', () => {
      // Act
      const instruction = models.triage.triageInstruction(
        '  Implement a snake game  ',
        types,
        SHARED,
      );

      // Assert
      expect({
        opens: instruction.startsWith(
          'An office has these agent types:\n- code-reviewer: Reviews changes\n- software-engineer: Builds things\n- technical-writer: Writes docs\n\n',
        ),
        maxLeads: instruction.includes(`Several leads (at most ${MAX_LEADS})`),
        format: instruction.includes(
          'type: <one agent type name from the list>\nname: <the short name>\nsplit: no',
        ),
        plannerRule: instruction.includes('settles its requirements first'),
        ends: instruction.endsWith('Do not do the task.\n\nThe task:\nImplement a snake game'),
      }).toEqual({ opens: true, maxLeads: true, format: true, plannerRule: false, ends: true });
    });

    it('sends work to build something to the analyst when the office has one, even when most of it is code', () => {
      // Act
      const instruction = models.triage.triageInstruction(
        'Fix it',
        [...types, anAgentType({ id: 'a', title: 'Analyst' })],
        SHARED,
      );

      // Assert
      expect(instruction).toContain(
        'goes to analyst, who settles its requirements first and leads the specialists (software engineer, QA, code reviewer and the ' +
          'others) through it, even when most of the work is code',
      );
    });

    it('gives work alone to whoever does its main part when the office does not share work out', () => {
      // Act
      const instruction = models.triage.triageInstruction('Fix it', [...types, productOwner], {
        shared: false,
      });

      // Assert
      expect(instruction.includes('settles its requirements first')).toBe(false);
    });

    it('clips a long task', () => {
      // Act
      const instruction = models.triage.triageInstruction('x'.repeat(2100), types, SHARED);

      // Assert
      expect(instruction.endsWith(`The task:\n${'x'.repeat(2000)}…`)).toBe(true);
    });
  });

  describe('parseTriage', () => {
    it('reads the type, the name and one task', () => {
      // Act
      const [triage] = models.triage.parseTriage(
        'type: software-engineer\nname: Snake game\nsplit: no',
        types,
      );

      // Assert
      expect(triage).toEqual({ agentTypeId: 'software-engineer', name: 'Snake game' });
    });

    it('reads Markdown, other cases and a type given by its title', () => {
      // Act
      const [triage] = models.triage.parseTriage(
        '**Type:** `Technical writer`\n- NAME: "Release notes"\n* Split: None.',
        types,
      );

      // Assert
      expect(triage).toEqual({ agentTypeId: 'w-123', name: 'Release notes' });
    });

    it.each(['no', 'none', 'one', 'single', 'não', 'nao', ''])(
      'reads "%s" as one task',
      (split) => {
        // Act
        const [triage] = models.triage.parseTriage(
          `type: software-engineer\nname: X\nsplit: ${split}`,
          types,
        );

        // Assert
        expect(triage?.each).toBeUndefined();
      },
    );

    it('reads several separate tasks', () => {
      // Act
      const [triage] = models.triage.parseTriage(
        'type: software-engineer\nname: Work items\nsplit: assigned work item, with its own pull request.',
        types,
      );

      // Assert
      expect(triage?.each).toBe('assigned work item, with its own pull request');
    });

    it('cuts a second copy of the answer run on after the name', () => {
      // Act
      const [triage] = models.triage.parseTriage(
        'type: software-engineer\nname: Kanban fixestype: developer\nsplit: no',
        types,
      );

      // Assert
      expect(triage?.name).toBe('Kanban fixes');
    });

    it('gives no name when the model gave none', () => {
      // Act
      const [triage] = models.triage.parseTriage('type: software-engineer', types);

      // Assert
      expect(triage).toEqual({ agentTypeId: 'software-engineer', name: '' });
    });

    it('reads the leads of unrelated pieces of work, skipping lines it cannot use', () => {
      // Arrange
      const answer = [
        'type: software-engineer',
        'name: Login and notes',
        'split: no',
        'lead: software-engineer | Login timeout fix | Fix the login timeout',
        'lead: technical-writer | Release notes | Write the 2.3 release notes | with | pipes',
        'lead: designer | Logo | Draw a logo',
        'lead: software-engineer | Missing task',
        'lead: software-engineer | Empty task |  ',
      ].join('\n');

      // Act
      const [triage] = models.triage.parseTriage(answer, types);

      // Assert
      expect(triage?.leads).toEqual([
        {
          agentTypeId: 'software-engineer',
          name: 'Login timeout fix',
          prompt: 'Fix the login timeout',
        },
        {
          agentTypeId: 'w-123',
          name: 'Release notes',
          prompt: 'Write the 2.3 release notes | with | pipes',
        },
      ]);
    });

    it('keeps one lead as no leads, and at most four', () => {
      // Arrange
      const lead = (n: number) => `lead: software-engineer | Piece ${n} | Do piece ${n}`;

      // Act
      const [one] = models.triage.parseTriage(
        `type: software-engineer\nname: X\n${lead(1)}`,
        types,
      );
      const [many] = models.triage.parseTriage(
        `type: software-engineer\nname: X\n${[1, 2, 3, 4, 5].map(lead).join('\n')}`,
        types,
      );

      // Assert
      expect({ one: one?.leads, many: many?.leads?.map((l) => l.name) }).toEqual({
        one: undefined,
        many: ['Piece 1', 'Piece 2', 'Piece 3', 'Piece 4'],
      });
    });

    it.each([
      ['name: X', 'the model named no agent type'],
      ['type: designer\nname: X', 'the model named "designer", which is not an agent type here'],
    ])('fails when the type is missing or unknown (%#)', (answer, reason) => {
      // Act
      const [, failure] = models.triage.parseTriage(answer, types);

      // Assert
      expect(failure).toEqual(new OracleFailure(reason));
    });
  });

  describe('leadPrompt', () => {
    const login = {
      agentTypeId: 'software-engineer',
      name: 'Login fix',
      prompt: 'Fix the login timeout  ',
    };
    const notes = { agentTypeId: 'w-123', name: 'Release notes', prompt: 'Write the notes' };
    const logo = { agentTypeId: 'w-123', name: 'Logo', prompt: 'Draw a logo' };

    it('gives the piece, says the other is someone else’s and quotes the request', () => {
      // Act
      const prompt = models.triage.leadPrompt(' Fix login and write notes ', login, [login, notes]);

      // Assert
      expect(prompt).toBe(
        'Fix the login timeout\n\n' +
          'The office read the user’s request as 2 unrelated pieces of work and gave each its own task and lead. This task is ' +
          '"Login fix"; "Release notes" is other people’s: do none of it. Report to the user when you finish.\n\n' +
          'The user’s request:\nFix login and write notes',
      );
    });

    it('names several others', () => {
      // Act
      const prompt = models.triage.leadPrompt('All three', notes, [login, notes, logo]);

      // Assert
      expect(prompt).toContain(
        'This task is "Release notes"; "Login fix", "Logo" are other people’s',
      );
    });
  });
});
