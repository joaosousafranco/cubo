import { TestModels } from '../../../test/TestModels';

const models = new TestModels();

describe('TemporaryAgentType', () => {
  describe('temporaryAgentType', () => {
    it('names the type for its task and its skills, and gives it those skills', () => {
      // Act
      const type = models.temporaryAgentType.temporaryAgentType({
        id: 'Ab-12-cd-34-ef',
        skills: [{ id: 'review' }, { id: 'plan' }],
        harnessId: 'h',
        defaultRunMode: 'manual',
      });

      // Assert
      expect({
        id: type.id,
        title: type.title,
        skills: type.skills,
        temporary: type.temporary,
        builtIn: type.builtIn,
      }).toEqual({
        id: 'task-ab12cd34',
        title: 'review, plan',
        skills: ['review', 'plan'],
        temporary: true,
        builtIn: false,
      });
    });

    it('shortens a long title', () => {
      // Act
      const type = models.temporaryAgentType.temporaryAgentType({
        id: 'x',
        skills: Array.from({ length: 10 }, (_, index) => ({ id: `a-rather-long-skill-${index}` })),
        harnessId: 'h',
        defaultRunMode: 'manual',
      });

      // Assert
      expect({ length: type.title.length, end: type.title.at(-1) }).toEqual({
        length: 80,
        end: '…',
      });
    });
  });
});
