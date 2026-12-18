import { TestModels } from '../../../test/TestModels';
import { BUILT_IN_AGENT_TYPES } from './BuiltInAgentTypes';
import { InvalidAgentTypeFailure } from './InvalidAgentTypeFailure';

const models = new TestModels();

describe('AgentTypeRules', () => {
  describe('createAgentType', () => {
    it('creates a custom agent type with trimmed fields', () => {
      const [type] = models.agentTypeRules.createAgentType('payments-dev', {
        title: ' Payments developer ',
        description: ' Knows payments ',
        instructions: ' Be careful with money ',
        harnessId: 'claude-code',
        defaultRunMode: 'manual',
      });

      expect(type).toEqual({
        id: 'payments-dev',
        title: 'Payments developer',
        description: 'Knows payments',
        instructions: 'Be careful with money',
        harnessId: 'claude-code',
        defaultRunMode: 'manual',
        builtIn: false,
      });
    });

    it('defaults description and instructions to empty', () => {
      const [type] = models.agentTypeRules.createAgentType('t', {
        title: 'T',
        harnessId: 'h',
        defaultRunMode: 'plan',
      });

      expect(type).toEqual({
        id: 't',
        title: 'T',
        description: '',
        instructions: '',
        harnessId: 'h',
        defaultRunMode: 'plan',
        builtIn: false,
      });
    });

    it.each([
      [
        { title: 'x'.repeat(41), harnessId: 'h' },
        'An agent type needs a title of 1 to 40 characters.',
      ],
      [{ title: ' ', instructions: ' ' }, 'An agent type needs a title or instructions.'],
    ])('refuses %o', (input, reason) => {
      const [, failure] = models.agentTypeRules.createAgentType('t', {
        ...input,
        defaultRunMode: 'manual',
      });

      expect(failure).toEqual(new InvalidAgentTypeFailure(reason));
    });
  });

  describe('any harness', () => {
    it('creates a type with no harness of its own, which runs on the office’s', () => {
      // Arrange
      const input = {
        title: 'Analyst',
        instructions: 'Find the numbers',
        defaultRunMode: 'plan',
      } as const;

      // Act
      const [type] = models.agentTypeRules.createAgentType('t', { ...input, harnessId: ' ' });

      // Assert
      expect({
        has: type !== undefined && 'harnessId' in type,
        runsOn: type && models.agentTypeRules.harnessIdOf(type, 'office-h'),
      }).toEqual({
        has: false,
        runsOn: 'office-h',
      });
    });

    it('runs a type that picks a harness on its own harness', () => {
      // Arrange
      const [type] = models.agentTypeRules.createAgentType('t', {
        title: 'T',
        harnessId: 'gemini-cli',
        defaultRunMode: 'plan',
      });

      // Act
      const harnessId = type && models.agentTypeRules.harnessIdOf(type, 'office-h');

      // Assert
      expect(harnessId).toBe('gemini-cli');
    });

    it('lets an update leave a type on any harness', () => {
      // Arrange
      const [type] = models.agentTypeRules.createAgentType('t', {
        title: 'T',
        harnessId: 'gemini-cli',
        defaultRunMode: 'plan',
      });

      // Act
      const [updated] = models.agentTypeRules.updateAgentType(type!, {
        title: 'T',
        defaultRunMode: 'plan',
      });

      // Assert
      expect(updated && 'harnessId' in updated).toBe(false);
    });

    it('takes a title from the instructions when none is given', () => {
      // Act
      const [type] = models.agentTypeRules.createAgentType('t', {
        instructions: 'Review pull requests for security',
        defaultRunMode: 'plan',
      });

      // Assert
      expect(type?.title).toBe('Review pull requests for security');
    });
  });

  describe('updateAgentType', () => {
    it("sets and clears an agent type's default model", () => {
      // Arrange
      const developer = BUILT_IN_AGENT_TYPES[0]!;
      const input = { title: 'Dev', harnessId: 'claude-code', defaultRunMode: 'manual' } as const;

      // Act
      const [withModel] = models.agentTypeRules.updateAgentType(developer, {
        ...input,
        model: ' tier:pro ',
      });
      const [without] = models.agentTypeRules.updateAgentType(
        { ...developer, model: 'opus' },
        { ...input, model: '' },
      );

      // Assert
      expect({ model: withModel?.model, cleared: without && 'model' in without }).toEqual({
        model: 'tier:pro',
        cleared: false,
      });
    });

    it("sets and clears an agent type's default effort", () => {
      // Arrange
      const developer = BUILT_IN_AGENT_TYPES[0]!;
      const input = { title: 'Dev', defaultRunMode: 'manual' } as const;

      // Act
      const [withEffort] = models.agentTypeRules.updateAgentType(developer, {
        ...input,
        effort: ' high ',
      });
      const [without] = models.agentTypeRules.updateAgentType(
        { ...developer, effort: 'high' },
        { ...input, effort: '' },
      );

      // Assert
      expect({ effort: withEffort?.effort, cleared: without && 'effort' in without }).toEqual({
        effort: 'high',
        cleared: false,
      });
    });

    it('updates a built-in type and keeps it built-in', () => {
      const developer = BUILT_IN_AGENT_TYPES[0]!;

      const [updated] = models.agentTypeRules.updateAgentType(developer, {
        title: 'Dev',
        harnessId: 'gemini-cli',
        defaultRunMode: 'yolo',
        instructions: 'Go',
      });

      expect(updated).toEqual({
        ...developer,
        title: 'Dev',
        harnessId: 'gemini-cli',
        defaultRunMode: 'yolo',
        instructions: 'Go',
        description: '',
      });
    });

    it('refuses an invalid update', () => {
      const [, failure] = models.agentTypeRules.updateAgentType(BUILT_IN_AGENT_TYPES[0]!, {
        title: '',
        harnessId: 'h',
        defaultRunMode: 'manual',
      });

      expect(failure).toEqual(
        new InvalidAgentTypeFailure('An agent type needs a title or instructions.'),
      );
    });
  });

  describe('initialsOf', () => {
    it.each([
      ['Code reviewer', 'CR'],
      ['Software Engineer', 'SE'],
      ['  ', '?'],
    ])('gives %s the initials %s', (title, initials) => {
      expect(models.agentTypeRules.initialsOf(title)).toBe(initials);
    });
  });

  it('ships built-in types with unique ids and instructions', () => {
    const ids = BUILT_IN_AGENT_TYPES.map((t) => t.id);

    expect(new Set(ids).size).toBe(ids.length);
    expect(BUILT_IN_AGENT_TYPES.every((t) => t.builtIn && t.instructions.length > 0)).toBe(true);
  });

  it('ships a documentation-producer that plans, asks the user and gets the documentation skills', () => {
    // Act
    const producer = BUILT_IN_AGENT_TYPES.find((type) => type.id === 'documentation-producer');

    // Assert
    expect({
      title: producer?.title,
      runMode: producer?.defaultRunMode,
      asks: producer?.instructions.includes('Ask the user which kind of documentation they want'),
      skills: producer?.skills,
    }).toEqual({
      title: 'Documentation Producer',
      runMode: 'plan',
      asks: true,
      skills: [
        'delegate-work',
        'draw-mockups-and-decks',
        'verify-before-claiming-done',
        'choose-a-documentation-format',
        'script-and-produce-feature-videos',
        'write-and-structure-shipped-docs',
        'build-an-onboarding-tutorial',
      ],
    });
  });

  describe('office tools', () => {
    it('takes the tools given, each once, and keeps a type’s tools when an update leaves them out', () => {
      // Arrange
      const input = { title: 'Dev', harnessId: 'h', defaultRunMode: 'manual' } as const;

      // Act
      const [created] = models.agentTypeRules.createAgentType('t', {
        ...input,
        tools: ['web', 'terminal', 'web'],
      });
      const [kept] = models.agentTypeRules.updateAgentType(created!, input);
      const [cleared] = models.agentTypeRules.updateAgentType(created!, { ...input, tools: [] });

      // Assert
      expect([created?.tools, kept?.tools, cleared?.tools]).toEqual([
        ['terminal', 'web'],
        ['terminal', 'web'],
        [],
      ]);
    });
  });

  describe('skills', () => {
    it('takes the skills given, each once, and keeps a type’s skills when an update leaves them out', () => {
      // Arrange
      const input = { title: 'Dev', harnessId: 'h', defaultRunMode: 'manual' } as const;

      // Act
      const [created] = models.agentTypeRules.createAgentType('t', {
        ...input,
        skills: ['review', ' review ', '', 'plan'],
      });
      const [kept] = models.agentTypeRules.updateAgentType(created!, input);
      const [cleared] = models.agentTypeRules.updateAgentType(created!, { ...input, skills: [] });

      // Assert
      expect([created?.skills, kept?.skills, cleared?.skills]).toEqual([
        ['review', 'plan'],
        ['review', 'plan'],
        [],
      ]);
    });
  });

  describe('recurrent', () => {
    it('takes whether its work repeats, and keeps it when an update leaves it out', () => {
      // Arrange
      const input = { title: 'Watcher', harnessId: 'h', defaultRunMode: 'manual' } as const;

      // Act
      const [created] = models.agentTypeRules.createAgentType('t', { ...input, recurrent: true });
      const [kept] = models.agentTypeRules.updateAgentType(created!, input);
      const [off] = models.agentTypeRules.updateAgentType(created!, { ...input, recurrent: false });

      // Assert
      expect([created?.recurrent, kept?.recurrent, off?.recurrent]).toEqual([true, true, false]);
    });
  });

  describe('abilities', () => {
    it('takes what its people may do, and keeps it when an update leaves it out', () => {
      // Arrange
      const input = { title: 'Reader', harnessId: 'h', defaultRunMode: 'manual' } as const;

      // Act
      const [created] = models.agentTypeRules.createAgentType('t', {
        ...input,
        mayWrite: false,
        mayRun: false,
      });
      const [kept] = models.agentTypeRules.updateAgentType(created!, input);
      const [on] = models.agentTypeRules.updateAgentType(created!, {
        ...input,
        mayWrite: true,
        mayRun: true,
      });

      // Assert
      expect([created, kept, on].map((type) => [type?.mayWrite, type?.mayRun])).toEqual([
        [false, false],
        [false, false],
        [true, true],
      ]);
    });
  });
});
