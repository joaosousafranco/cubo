import { aFloor, anAgentType, aStaffMember, aTask } from '../../../test/builders';
import { TestModels } from '../../../test/TestModels';
import { CHAT_TASKS_SHOWN } from './FloorChatPersona';

const models = new TestModels();

describe('FloorChatPersona', () => {
  describe('floorChatPersona', () => {
    it('tells the chat about the floor, its people, the agent types and its latest tasks', () => {
      // Arrange
      const floor = aFloor({
        name: 'orders\napi',
        git: { baseBranch: 'main' },
        departments: [
          { id: 'dep-1', name: 'Engineering', color: 'violet' },
          { id: 'dep-2', name: 'QA', color: 'sky' },
        ],
      });
      const people = [
        aStaffMember(),
        aStaffMember({ id: 'staff-2', name: 'Tó', departmentId: 'gone', agentTypeId: 'ghost' }),
      ];
      const agentTypes = [
        anAgentType({ id: 'tester', title: 'Tester', description: 'Tests\nthings' }),
        anAgentType(),
      ];
      const tasks = [
        aTask({ title: 'Old', status: 'closed', createdAt: '2026-12-01T10:00:00.000Z' }),
        aTask({
          id: 't2',
          title: 'New',
          status: 'waiting',
          staffId: undefined,
          createdAt: '2026-12-10T10:00:00.000Z',
        }),
        aTask({ id: 't3', title: 'Part', parentTaskId: 't2' }),
      ];

      // Act
      const persona = models.floorChatPersona.floorChatPersona({
        floor,
        people,
        agentTypes,
        tasks,
      });

      // Assert
      expect(persona.split('\n## How you work')[0]).toBe(
        [
          '# The brainstorming partner of the floor orders api',
          '',
          'You work in Cubo, a virtual office that hires people of an agent type (a business analyst, a software engineer, a QA...) and gives them tasks. Each floor is a folder or repository the office works in.',
          '',
          '## The floor',
          '',
          '- Name: orders api',
          '- Folder: /work/orders-api',
          '- A git repository; tasks branch from main, each in a worktree of its own.',
          '',
          '## Its departments and people',
          '',
          '- Engineering: Rita (Software Engineer)',
          '- QA: nobody yet',
          '- In no department: Tó (ghost)',
          '',
          '## The agent types people can be hired as',
          '',
          '- software-engineer (Software Engineer): Builds things',
          '- tester (Tester): Tests things',
          '',
          '## Its latest tasks',
          '',
          '- New: waiting for the user, Software Engineer, started 2026-12-10',
          '- Old: closed, Rita (Software Engineer), started 2026-12-01',
          '',
          'This is what the office knew when the chat opened. Some of it can be out of date now.',
          '',
        ].join('\n'),
      );
    });

    it('answers as the person asked from their card, about their open work', () => {
      // Arrange
      const person = aStaffMember();
      const tasks = [
        aTask({ title: 'Older', status: 'idle', updatedAt: '2026-12-01T10:00:00.000Z' }),
        aTask({
          id: 't2',
          title: 'Newer',
          status: 'working',
          updatedAt: '2026-12-10T10:00:00.000Z',
        }),
        aTask({ id: 't3', title: 'Done', status: 'closed' }),
        aTask({ id: 't4', title: 'Theirs', staffId: 'staff-2' }),
      ];

      // Act
      const persona = models.floorChatPersona.floorChatPersona({
        floor: aFloor(),
        people: [person],
        agentTypes: [anAgentType()],
        tasks,
        person,
      });
      const idle = models.floorChatPersona.floorChatPersona({
        floor: aFloor(),
        people: [person],
        agentTypes: [],
        tasks: [],
        person,
      });

      // Assert
      expect({
        title: persona.split('\n')[0],
        work: persona.split('## What you work on\n\n')[1]?.split('\n\n')[0],
        voice: persona.includes('Answer as Rita, in the first person.'),
        idle: idle.includes('- Nothing open right now.'),
        untyped: idle.split('\n')[0],
      }).toEqual({
        title: '# Rita, Software Engineer on the floor orders-api',
        work: '- Newer: working\n- Older: finished, still open',
        voice: true,
        idle: true,
        untyped: '# Rita, software-engineer on the floor orders-api',
      });
    });

    it('says so when the floor has nobody and no task, and is no git repository', () => {
      // Act
      const persona = models.floorChatPersona.floorChatPersona({
        floor: aFloor(),
        people: [],
        agentTypes: [],
        tasks: [],
      });

      // Assert
      expect({
        git: persona.includes('- Not a git repository: tasks work in the folder itself.'),
        nobody: persona.includes('- Engineering: nobody yet\n- Nobody works here yet.'),
        noTask: persona.includes('- No task yet.'),
      }).toEqual({ git: true, nobody: true, noTask: true });
    });

    it('names the branch a git floor without a base branch works from', () => {
      // Act
      const persona = models.floorChatPersona.floorChatPersona({
        floor: aFloor({ git: {} }),
        people: [],
        agentTypes: [],
        tasks: [],
      });

      // Assert
      expect(persona).toContain('tasks branch from its current branch');
    });

    it('tells only the latest tasks', () => {
      // Arrange
      const tasks = Array.from({ length: CHAT_TASKS_SHOWN + 2 }, (_, index) =>
        aTask({
          id: `t${index}`,
          title: `Task ${index}`,
          createdAt: `2026-12-${String(index + 1).padStart(2, '0')}`,
        }),
      );

      // Act
      const persona = models.floorChatPersona.floorChatPersona({
        floor: aFloor(),
        people: [],
        agentTypes: [],
        tasks,
      });

      // Assert
      expect({
        shown: persona.match(/^- Task /gm)?.length,
        oldest: persona.includes('Task 0:'),
      }).toEqual({
        shown: CHAT_TASKS_SHOWN,
        oldest: false,
      });
    });
  });
});
