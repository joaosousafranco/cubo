import { mock } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { TEST_NOW } from '../../../../test/TestSystem';
import type { AgentType } from '../../../domain/models/AgentType';
import type { Floor } from '../../../domain/models/Floor';
import type { Skill } from '../../../domain/models/Skill';
import type { SkillLibrary } from '../../../domain/services/skill-library/SkillLibrary';
import type { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
import { TaskSkills } from '../task-skills/TaskSkills';
import { SkillTools } from './SkillTools';

const models = new TestModels();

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

function setup(
  types: AgentType[] = [anAgentType({ skills: ['test-first'] })],
  floors: Floor[] = [aFloor()],
) {
  const library = mock<SkillLibrary>({
    proposals: () => [],
    forType: (type: AgentType) => (type.skills?.includes('test-first') ? [SKILL] : []),
  });
  const tasks = new Map([['task-1', aTask()]]);
  const [list, read] = new SkillTools(
    new TaskSkills(
      library,
      mock<TaskJournal>({ get: (id: string) => tasks.get(id), all: () => [...tasks.values()] }),
      new InMemoryRepository(types),
      new InMemoryRepository(floors),
      models.floorLibrary,
      models.libraryProposals,
    ),
  ).tools();
  return { list: list!, read: read! };
}

describe('SkillTools', () => {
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
      {
        text: 'You have no skill called test-first. Your agent type has no skills.',
        isError: true,
      },
    ]);
  });

  it('refuses a task that is gone', async () => {
    // Arrange
    const { list, read } = setup();

    // Act
    const replies = [
      await list.call({ taskId: 'nope' }, {}),
      await read.call({ taskId: 'nope' }, { id: 'x' }),
    ];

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
    const replies = [
      await hiding.list.call({ taskId: 'task-1' }, {}),
      await gone.list.call({ taskId: 'task-1' }, {}),
    ];

    // Assert
    expect(replies.map((reply) => reply.text)).toEqual([
      'Your agent type has no skills.',
      'Your skills:\n- test-first: Write the test first.',
    ]);
  });
});

describe('skill files', () => {
  const sources = (skills: readonly Skill[]) => {
    const tasks = new Map([['task-1', aTask()]]);
    return new TaskSkills(
      mock<SkillLibrary>({ forType: () => [...skills], proposals: () => [] }),
      mock<TaskJournal>({ get: (id: string) => tasks.get(id), all: () => [...tasks.values()] }),
      new InMemoryRepository([anAgentType()]),
      new InMemoryRepository([aFloor()]),
      models.floorLibrary,
      models.libraryProposals,
    );
  };

  it('names a skill’s files when it is read, and reads one of them', async () => {
    // Arrange
    const [, read] = new SkillTools(sources([RELEASE, SKILL])).tools();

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
});

describe('proposed skills', () => {
  const proposed = (id: string, taskId: string): Skill => ({
    ...SKILL,
    id,
    description: `What ${id} does.`,
    proposal: { taskId, taskTitle: 'Grow' },
  });

  function setupProposals(skills: Skill[], types: AgentType[]) {
    const tasks = new Map([
      ['task-1', aTask()],
      ['task-2', aTask({ id: 'task-2', parentTaskId: 'task-1' })],
      ['task-3', aTask({ id: 'task-3' })],
    ]);
    const [list, read] = new SkillTools(
      new TaskSkills(
        mock<SkillLibrary>({
          forType: (type: AgentType) => skills.filter((skill) => type.skills?.includes(skill.id)),
          proposals: () => skills.filter((skill) => skill.proposal),
        }),
        mock<TaskJournal>({
          get: (id: string) => tasks.get(id),
          all: () => [...tasks.values()],
        }),
        new InMemoryRepository(types),
        new InMemoryRepository([aFloor()]),
        models.floorLibrary,
        models.libraryProposals,
      ),
    ).tools();
    return { list: list!, read: read! };
  }

  it('gives a task and its sub-tasks the skills it proposed, and not another task’s', async () => {
    // Arrange
    const { list, read } = setupProposals([proposed('post', 'task-1')], [anAgentType()]);

    // Act
    const own = await list.call({ taskId: 'task-1' }, {});
    const sub = await list.call({ taskId: 'task-2' }, {});
    const other = await list.call({ taskId: 'task-3' }, {});
    const text = await read.call({ taskId: 'task-2' }, { id: 'post' });

    // Assert
    expect([own.text, sub.text, other.text]).toEqual([
      'Your skills:\n- post: What post does.',
      'Your skills:\n- post: What post does.',
      'Your agent type has no skills.',
    ]);
    expect(text.text).toContain('Red, green, refactor.');
  });

  it('lists a proposed skill its type names once, and hides one another task proposed even then', async () => {
    // Arrange
    const types = [anAgentType({ skills: ['post', 'theirs'] })];
    const { list } = setupProposals(
      [proposed('post', 'task-1'), proposed('theirs', 'task-3')],
      types,
    );

    // Act
    const reply = await list.call({ taskId: 'task-1' }, {});

    // Assert
    expect(reply.text).toBe('Your skills:\n- post: What post does.');
  });
});
