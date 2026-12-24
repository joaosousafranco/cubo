import { mock } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { TEST_NOW } from '../../../../test/TestSystem';
import type { Skill } from '../../../domain/models/Skill';
import type { SkillLibrary } from '../../../domain/services/skill-library/SkillLibrary';
import type { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
import { TaskSkills } from '../task-skills/TaskSkills';
import { SkillPrompts } from './SkillPrompts';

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

function skillPrompts(skills: readonly Skill[], text?: string) {
  const tasks = new Map([['task-1', aTask()]]);
  return new SkillPrompts(
    new TaskSkills(
      mock<SkillLibrary>({
        forType: () => skills.map((skill) => (text ? { ...skill, text } : skill)),
        proposals: () => [],
      }),
      mock<TaskJournal>({ get: (id: string) => tasks.get(id), all: () => [...tasks.values()] }),
      new InMemoryRepository([anAgentType()]),
      new InMemoryRepository([aFloor()]),
      models.floorLibrary,
      models.libraryProposals,
    ),
    models.skillFiles,
  );
}

describe('SkillPrompts', () => {
  describe('happy path', () => {
    it('offers the skills the user may run by name as prompts, and none for a task gone', async () => {
      // Arrange
      const prompts = skillPrompts([RELEASE, SKILL]);
      const broken = skillPrompts([RELEASE], 'not a skill');

      // Act
      const offered = await prompts.promptsFor('task-1');
      const gone = await prompts.promptsFor('task-9');
      const [unreadable] = await broken.promptsFor('task-1');

      // Assert
      expect({ offered, gone, unreadable: unreadable?.text.split('\n')[2] }).toEqual({
        offered: [
          {
            name: 'release',
            description: 'Cuts a release.',
            text: expect.stringMatching(
              /^Use your skill release:\n\nTag it\.\n\n---\nThis skill's folder also has/,
            ),
          },
        ],
        gone: [],
        unreadable: 'not a skill',
      });
    });
  });
});
