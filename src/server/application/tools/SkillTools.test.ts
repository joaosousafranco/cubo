import type { AgentType } from '../../domain/models/agent-type/AgentType';
import type { Floor } from '../../domain/models/floor/Floor';
import type { Skill } from '../../domain/models/library/Skill';
import { aFloor, anAgentType, aTask } from '../../test/builders';
import { InMemoryRepository } from '../../test/InMemoryRepository';
import { TEST_NOW } from '../../test/TestSystem';
import { skillPrompts, skillTools } from './SkillTools';

const SKILL: Skill = {
  id: 'test-first',
  description: 'Write the test first.',
  userInvocable: false,
  text: '---\nname: test-first\ndescription: Write the test first.\n---\nRed, green, refactor.',
  builtIn: false,
  createdAt: TEST_NOW,
  updatedAt: TEST_NOW,
};

const RELEASE: Skill = {
  ...SKILL,
  id: 'release',
  description: 'Cuts a release.',
  userInvocable: true,
  text: '---\nname: release\ndescription: Cuts a release.\nuser-invocable: true\n---\nTag it.',
  files: [{ path: 'scripts/tag.sh', text: 'git tag' }],
};

function setup(types: AgentType[] = [anAgentType({ skills: ['test-first'] })], floors: Floor[] = [aFloor()]) {
  const library = {
    forType: (type: Pick<AgentType, 'skills'>) => (type.skills?.includes('test-first') ? [SKILL] : []),
  };
  const tasks = new Map([['task-1', aTask()]]);
  const [list, read] = skillTools(
    library,
    { get: (id) => tasks.get(id) },
    new InMemoryRepository(types),
    new InMemoryRepository(floors),
  );
  return { list: list!, read: read! };
}

describe('skillTools', () => {
  it('lists the skills of the task’s agent type, and reads one', async () => {
    // Arrange
    const { list, read } = setup();

    // Act
    const replies = [
      await list.call({ taskId: 'task-1' }, {}),
      await read.call({ taskId: 'task-1' }, { id: ' test-first ' }),
    ];

    // Assert
    expect(replies).toEqual([
      { text: 'Your skills:\n- test-first: Write the test first.', isError: false },
      { text: SKILL.text, isError: false },
    ]);
  });

  it('says when the type has no skills, or is gone, and refuses a skill it does not have', async () => {
    // Arrange
    const none = setup([anAgentType()]);
    const gone = setup([]);

    // Act
    const replies = [
      await none.list.call({ taskId: 'task-1' }, {}),
      await gone.list.call({ taskId: 'task-1' }, {}),
      await none.read.call({ taskId: 'task-1' }, { id: 'test-first' }),
    ];

    // Assert
    expect(replies).toEqual([
      { text: 'Your agent type has no skills.', isError: false },
      { text: 'Your agent type has no skills.', isError: false },
      { text: 'You have no skill called test-first. Your agent type has no skills.', isError: true },
    ]);
  });

  it('refuses a task that is gone', async () => {
    // Arrange
    const { list, read } = setup();

    // Act
    const replies = [await list.call({ taskId: 'nope' }, {}), await read.call({ taskId: 'nope' }, { id: 'x' })];

    // Assert
    expect(replies).toEqual([
      { text: 'This task is gone.', isError: true },
      { text: 'This task is gone.', isError: true },
    ]);
  });

  it('leaves out a skill the floor’s library does not have, and keeps them all for a floor that is gone', async () => {
    // Arrange
    const hiding = setup(undefined, [aFloor({ hiddenSkills: ['test-first'] })]);
    const gone = setup(undefined, []);

    // Act
    const replies = [await hiding.list.call({ taskId: 'task-1' }, {}), await gone.list.call({ taskId: 'task-1' }, {})];

    // Assert
    expect(replies.map((reply) => reply.text)).toEqual([
      'Your agent type has no skills.',
      'Your skills:\n- test-first: Write the test first.',
    ]);
  });
});

describe('skill files and prompts', () => {
  const sources = (skills: readonly Skill[], text?: string) => {
    const tasks = new Map([['task-1', aTask()]]);
    return {
      library: { forType: () => skills.map((skill) => (text ? { ...skill, text } : skill)) },
      journal: { get: (id: string) => tasks.get(id) },
      agentTypes: new InMemoryRepository([anAgentType()]),
      floors: new InMemoryRepository([aFloor()]),
    };
  };

  it('names a skill’s files when it is read, and reads one of them', async () => {
    // Arrange
    const { library, journal, agentTypes, floors } = sources([RELEASE, SKILL]);
    const [, read] = skillTools(library, journal, agentTypes, floors);

    // Act
    const replies = [
      await read!.call({ taskId: 'task-1' }, { id: 'release' }),
      await read!.call({ taskId: 'task-1' }, { id: 'release', file: ' scripts/tag.sh ' }),
      await read!.call({ taskId: 'task-1' }, { id: 'release', file: 'nope.sh' }),
      await read!.call({ taskId: 'task-1' }, { id: 'test-first', file: 'nope.sh' }),
    ];

    // Assert
    expect(replies.map((reply) => [reply.isError, reply.text])).toEqual([
      [false, expect.stringContaining('also has: scripts/tag.sh. Read one with skills_read')],
      [false, 'git tag'],
      [true, expect.stringContaining('The skill release has no file nope.sh.\n\n---\nThis skill')],
      [true, 'The skill test-first has no file nope.sh. It has no files.'],
    ]);
  });

  it('offers the skills the user may run by name as prompts, and none for a task gone', async () => {
    // Arrange
    const prompts = skillPrompts(sources([RELEASE, SKILL]));
    const broken = skillPrompts(sources([RELEASE], 'not a skill'));

    // Act
    const offered = await prompts('task-1');
    const gone = await prompts('task-9');
    const [unreadable] = await broken('task-1');

    // Assert
    expect({ offered, gone, unreadable: unreadable?.text.split('\n')[2] }).toEqual({
      offered: [
        {
          name: 'release',
          description: 'Cuts a release.',
          text: expect.stringMatching(/^Use your skill release:\n\nTag it\.\n\n---\nThis skill's folder also has/),
        },
      ],
      gone: [],
      unreadable: 'not a skill',
    });
  });
});
