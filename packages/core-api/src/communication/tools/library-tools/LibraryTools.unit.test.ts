import { Fail, mock, Ok } from '@jsfsi-core/ts-crossplatform';
import { anAgentType, aStaffMember, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { InvalidAgentTypeFailure } from '../../../domain/models/InvalidAgentTypeFailure';
import { InvalidSkillFailure } from '../../../domain/models/InvalidSkillFailure';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import { TaskNotFoundFailure } from '../../../domain/models/TaskNotFoundFailure';
import type { LibraryProposalsService } from '../../../domain/services/library-proposals-service/LibraryProposalsService';
import type { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
import { LibraryTools } from './LibraryTools';

function setup(service: Partial<LibraryProposalsService> = {}) {
  const tasks = [aTask(), aTask({ id: 'task-2', staffId: undefined })];
  const journal = mock<TaskJournal>({ get: (id: string) => tasks.find((task) => task.id === id) });
  const proposals = mock<LibraryProposalsService>({
    proposeSkill: vi.fn(async () => Ok(undefined)),
    proposeType: vi.fn(async () =>
      Ok({ agentType: anAgentType({ id: 'type-9', title: 'Content writer' }), capped: [] }),
    ),
    ...service,
  });
  const [skill, type] = new LibraryTools(
    proposals,
    journal,
    new InMemoryRepository([aStaffMember()]),
  ).tools();
  return { skill: skill!, type: type!, proposals };
}

describe('LibraryTools', () => {
  it('offers a tool for a skill and one for an agent type', () => {
    // Act
    const { skill, type } = setup();

    // Assert
    expect([skill.name, type.name]).toEqual(['skills_propose', 'agent_types_propose']);
  });

  describe('skills_propose', () => {
    it('proposes the skill from the task, naming its person when it has one, and says how to use it', async () => {
      // Arrange
      const { skill, proposals } = setup();

      // Act
      const reply = await skill.call({ taskId: 'task-1' }, { id: ' post ' });
      await skill.call({ taskId: 'task-2' }, { id: 'post' });

      // Assert
      expect(reply.text).toBe(
        'Proposed the skill post. Read it with skills_read; agent types you propose may name it in skills. The user keeps it for the floor or drops it with your work.',
      );
      expect(proposals.proposeSkill).toHaveBeenNthCalledWith(1, 'task-1', ' post ', 'Rita');
      expect(proposals.proposeSkill).toHaveBeenNthCalledWith(2, 'task-2', 'post', undefined);
    });

    it('refuses with the reason, for a task that is gone, and when the office cannot save it', async () => {
      // Arrange
      const refusals = [
        new InvalidSkillFailure('A task proposes at most 10 skills.'),
        new TaskNotFoundFailure('task-1'),
        new StorageFailure('disk'),
      ];
      const replies: string[] = [];

      // Act
      for (const failure of refusals) {
        const { skill } = setup({ proposeSkill: async () => Fail(failure) });
        replies.push((await skill.call({ taskId: 'task-1' }, { id: 'post' })).text);
      }

      // Assert
      expect(replies).toEqual([
        'Not proposed: A task proposes at most 10 skills.',
        'This task is gone.',
        'Not proposed: the office could not save it.',
      ]);
    });
  });

  describe('agent_types_propose', () => {
    it('proposes the type and says how to delegate to it', async () => {
      // Arrange
      const { type, proposals } = setup();

      // Act
      const reply = await type.call({ taskId: 'task-1' }, { agentMd: '---\n---' });

      // Assert
      expect(reply.text).toBe(
        'Proposed the agent type Content writer. Delegate to it with colleagues_delegate, agentType "type-9". The user keeps it for the floor or drops it with your work.',
      );
      expect(proposals.proposeType).toHaveBeenCalledWith('task-1', '---\n---', 'Rita');
    });

    it('says what the office lowered', async () => {
      // Arrange
      const { type } = setup({
        proposeType: async () =>
          Ok({
            agentType: anAgentType({ id: 'type-9', title: 'Content writer' }),
            capped: ['may-run', 'tools: browser'],
          }),
      });

      // Act
      const reply = await type.call({ taskId: 'task-1' }, { agentMd: 'x' });

      // Assert
      expect(reply.text).toContain(
        'It cannot have more than you have, so the office lowered: may-run; tools: browser.',
      );
    });

    it('refuses with the reason', async () => {
      // Arrange
      const { type } = setup({
        proposeType: async () => Fail(new InvalidAgentTypeFailure('An agent type needs a title.')),
      });

      // Act
      const reply = await type.call({ taskId: 'task-1' }, { agentMd: 'x' });

      // Assert
      expect(reply).toEqual({ text: 'Not proposed: An agent type needs a title.', isError: true });
    });
  });
});
