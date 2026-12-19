import { TestModels } from '../../../test/TestModels';
import type { AgentType } from './AgentType';
import type { Floor } from './Floor';
import { RECURRENT_SECTION, SCRIPTS_SECTION } from './Instructions';
import { DIRECTOR_SECTION, LEAD_ROLE } from './LeadAnswer';
import type { StaffMember } from './StaffMember';

const models = new TestModels();

const floor: Floor = {
  id: 'f',
  name: 'orders-api',
  path: '/w/orders-api',
  departments: [],
  createdAt: 'now',
};
const agentType: AgentType = {
  id: 'software-engineer',
  title: 'Software Engineer',
  description: '',
  instructions: 'Write tests first.',
  harnessId: 'h',
  defaultRunMode: 'manual',
  builtIn: true,
};
const member: StaffMember = {
  id: 's',
  floorId: 'f',
  departmentId: 'd',
  name: 'Rita',
  look: { skin: 0, hair: 0, hairStyle: 0, shirt: 0, accessory: 0 },
  agentTypeId: 'software-engineer',
  notes: 'Answer in Portuguese.',
  hiredAt: 'now',
  autoHired: false,
};

describe('Instructions', () => {
  describe('composeInstructions', () => {
    it('introduces the person, their role, department and notes', () => {
      const text = models.instructions.composeInstructions({
        floor,
        agentType,
        member,
        department: { id: 'd', name: 'Engineering', color: 'violet' },
      });

      expect(text).toBe(
        [
          'You are Rita, a Software Engineer working in the Engineering department at Cubo, on the floor "orders-api" (/w/orders-api).',
          'Write tests first.',
          '## Notes for Rita\nAnswer in Portuguese.',
          SCRIPTS_SECTION,
        ].join('\n\n'),
      );
    });

    it('tells the floor director what the seat is for, what it may not do and how to watch the leads', () => {
      // Act
      const text = models.instructions.composeInstructions({
        floor: { ...floor, lead: { staffId: 's', since: 'now' } },
        agentType,
        member,
      });

      // Assert
      expect({
        section: text.includes(DIRECTOR_SECTION),
        role: DIRECTOR_SECTION.includes(LEAD_ROLE),
        tools: [
          'floor_tasks',
          'floor_message',
          'floor_task_start',
          'leads_restart',
          'rules_propose',
        ].every((tool) => text.includes(tool)),
        removed: ['leads_list', 'leads_message'].some((tool) => text.includes(tool)),
      }).toEqual({ section: true, role: true, tools: true, removed: false });
    });

    it('leaves out what is empty', () => {
      const text = models.instructions.composeInstructions({
        floor,
        agentType: { ...agentType, instructions: '' },
        member: { ...member, notes: '' },
      });

      expect(text).toBe(
        [
          'You are Rita, a Software Engineer working at Cubo, on the floor "orders-api" (/w/orders-api).',
          SCRIPTS_SECTION,
        ].join('\n\n'),
      );
    });

    it('has people script deterministic work, unless their type may not run commands', () => {
      // Act
      const texts = [agentType, { ...agentType, mayRun: false }].map((type) =>
        models.instructions.composeInstructions({ floor, agentType: type, member }),
      );

      // Assert
      expect(texts.map((text) => text.includes(SCRIPTS_SECTION))).toEqual([true, false]);
    });

    it('has people keep a floor’s own helper scripts through the office and run the kept ones', () => {
      // Act
      const text = SCRIPTS_SECTION.replace(/\s+/g, ' ');

      // Assert
      expect({
        propose: text.includes(
          'write it in .cubo/scripts/ in your folder and propose keeping it with scripts_propose',
        ),
        run: text.includes('Your task starts with the kept scripts, when the floor has any.'),
      }).toEqual({ propose: true, run: true });
    });

    it('tells a lead who their colleagues are, and a sub-task that it cannot give work out', () => {
      // Arrange
      const tester = {
        ...agentType,
        id: 'tester',
        title: 'Tester',
        description: 'Runs the tests.',
      };

      // Act
      const lead = models.instructions.composeInstructions({
        floor,
        agentType,
        member,
        agentTypes: [agentType, tester],
      });
      const sub = models.instructions.composeInstructions({
        floor,
        agentType,
        member,
        agentTypes: [agentType, tester],
        subTask: true,
      });

      // Assert
      expect({
        lead: lead.split('\n\n').at(-1)?.split('\n').slice(0, 3),
        sub: sub.split('\n\n').at(-1)?.split('\n')[0],
      }).toEqual({
        lead: [
          '## Your colleagues',
          'You lead this task. Colleagues of other agent types work next to you:',
          '- tester (Tester): Runs the tests.',
        ],
        sub: '## A sub-task',
      });
    });

    it('follows the office’s teamwork setting', () => {
      // Arrange
      const tester = {
        ...agentType,
        id: 'tester',
        title: 'Tester',
        description: 'Runs the tests.',
      };

      // Act
      const alone = models.instructions.composeInstructions({
        floor,
        agentType,
        member,
        agentTypes: [agentType, tester],
        teamwork: 'alone',
      });

      // Assert
      expect(alone.split('\n\n').at(-1)?.split('\n')[0]).toBe('## Working alone');
    });

    it('ends with the skills its agent type uses', () => {
      // Act
      const instructions = models.instructions.composeInstructions({
        floor,
        agentType,
        member,
        skills: [{ id: 'test-first', description: 'Write the test first.', userInvocable: false }],
      });

      // Assert
      expect(instructions.split('\n\n').at(-1)).toBe(
        '## Your skills\nBefore work a skill covers, read it with the office tool `skills_read` and follow it.\n- test-first: Write the test first.',
      );
    });

    it('tells the people of a type whose work repeats to schedule it, last', () => {
      // Act
      const recurrent = models.instructions.composeInstructions({
        floor,
        agentType: { ...agentType, recurrent: true },
        member,
      });
      const once = models.instructions.composeInstructions({ floor, agentType, member });

      // Assert
      expect({
        last: recurrent.endsWith(RECURRENT_SECTION),
        once: once.includes('## Your work repeats'),
      }).toEqual({
        last: true,
        once: false,
      });
    });

    it('tells the people of a type what they may not do', () => {
      // Act
      const neither = models.instructions.composeInstructions({
        floor,
        agentType: { ...agentType, mayWrite: false, mayRun: false },
        member,
      });
      const write = models.instructions.composeInstructions({
        floor,
        agentType: { ...agentType, mayWrite: false },
        member,
      });
      const run = models.instructions.composeInstructions({
        floor,
        agentType: { ...agentType, mayRun: false },
        member,
      });

      // Assert
      expect(
        [neither, write, run].map((text) => /but not (.*): the office/.exec(text)?.[1]),
      ).toEqual([
        'write, move or delete files or run commands',
        'write, move or delete files',
        'run commands',
      ]);
    });
  });
});
