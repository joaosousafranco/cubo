import { TestModels } from '../../../test/TestModels';
import type { AgentType } from './AgentType';
import type { Floor } from './Floor';
import { RECURRENT_SECTION, SCRIPTS_SECTION, WHO_YOU_ARE } from './Instructions';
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
    it('starts with what every person of the type shares, and ends with who the person is: name, department and notes', () => {
      const text = models.instructions.composeInstructions({
        floor,
        agentType,
        member,
        department: { id: 'd', name: 'Engineering', color: 'violet' },
      });

      expect(text).toBe(
        [
          'You work at Cubo, on the floor "orders-api" (/w/orders-api), as a person of the agent type Software Engineer. The section "Who you are", near the end, says which person you are.',
          'Write tests first.',
          SCRIPTS_SECTION,
          '## Who you are\nYou are Rita, of the agent type Software Engineer, in the Engineering department.\nNotes for Rita:\nAnswer in Portuguese.',
        ].join('\n\n'),
      );
    });

    it('gives two people of one type on one floor the same prompt up to who they are, so their harness can cache it', () => {
      // Arrange
      const tester = {
        ...agentType,
        id: 'tester',
        title: 'Tester',
        description: 'Runs the tests.',
      };
      const shared = {
        floor: { ...floor, lead: { staffId: 'boss', since: 'now' } },
        agentType: { ...agentType, recurrent: true, mayWrite: false },
        agentTypes: [agentType, tester],
        teamwork: 'share' as const,
        skills: [{ id: 'test-first', description: 'Write the test first.', userInvocable: false }],
      };

      // Act
      const rita = models.instructions.composeInstructions({
        ...shared,
        member,
        department: { id: 'd', name: 'Engineering', color: 'violet' },
      });
      const boss = models.instructions.composeInstructions({
        ...shared,
        member: { ...member, id: 'boss', name: 'Rui', notes: '' },
      });

      // Assert
      const split = (text: string) => {
        const at = text.indexOf(`\n\n${WHO_YOU_ARE}`);
        return { prefix: text.slice(0, at), who: text.slice(at + 2) };
      };
      let common = 0;
      while (common < rita.length && rita[common] === boss[common]) common += 1;
      expect({
        samePrefix: split(rita).prefix === split(boss).prefix,
        commonCoversPrefix: common >= split(rita).prefix.length,
        prefixHasSharedParts: [
          'Write tests first.',
          '## Your skills',
          '## Your colleagues',
          SCRIPTS_SECTION,
          '## What you may do',
          RECURRENT_SECTION,
        ].map((part) => split(rita).prefix.includes(part)),
        prefixNamesNobody: [
          'Rita',
          'Rui',
          'Engineering',
          'Answer in Portuguese',
          '## Your floor',
        ].some((part) => split(rita).prefix.includes(part) || split(boss).prefix.includes(part)),
        whoRita: split(rita).who.split('\n')[1],
        whoBoss: split(boss).who.split('\n')[1],
        bossDirects: split(boss).who.includes(DIRECTOR_SECTION),
      }).toEqual({
        samePrefix: true,
        commonCoversPrefix: true,
        prefixHasSharedParts: [true, true, true, true, true, true],
        prefixNamesNobody: false,
        whoRita:
          'You are Rita, of the agent type Software Engineer, in the Engineering department.',
        whoBoss: 'You are Rui, of the agent type Software Engineer.',
        bossDirects: true,
      });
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
          'You work at Cubo, on the floor "orders-api" (/w/orders-api), as a person of the agent type Software Engineer. The section "Who you are", near the end, says which person you are.',
          SCRIPTS_SECTION,
          '## Who you are\nYou are Rita, of the agent type Software Engineer.',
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
          'write it in .cubo/scripts/ in your folder and propose it with scripts_propose',
        ),
        run: text.includes('A kept script that fits → run it first.'),
      }).toEqual({ propose: true, run: true });
    });

    it('has people look for repeated, deterministic work on their own and propose a script with what it saves', () => {
      // Act
      const text = SCRIPTS_SECTION.replace(/\s+/g, ' ');

      // Assert
      expect({
        unprompted: text.includes('Notice it without being asked'),
        repeats: text.includes('work that repeats across tasks, such as a scheduled or later run'),
        saves: text.includes('Fill `saves` (one sentence, up to 200 characters)'),
        uses: text.includes('`uses` (up to 10 command names, each up to 40 characters)'),
        why: text.includes('Say in one sentence why the work is deterministic'),
        noVendor: /claude|gemini|codex|openai|anthropic/i.test(text),
      }).toEqual({
        unprompted: true,
        repeats: true,
        saves: true,
        uses: true,
        why: true,
        noVendor: false,
      });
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
      const section = (text: string, heading: string) =>
        text
          .split('\n\n')
          .find((one) => one.startsWith(heading))
          ?.split('\n')
          .slice(0, 3);
      expect({
        lead: section(lead, '## Your colleagues'),
        sub: sub.split('\n\n').at(-1)?.split('\n')[0],
        subColleagues: sub.includes('## Your colleagues'),
      }).toEqual({
        lead: [
          '## Your colleagues',
          'You lead this task. Colleagues of other agent types work next to you:',
          '- tester (Tester): Runs the tests.',
        ],
        sub: '## A sub-task',
        subColleagues: false,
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
      expect(alone.split('\n\n').some((one) => one.startsWith('## Working alone'))).toBe(true);
    });

    it('lists the skills its agent type uses right after the type’s instructions', () => {
      // Act
      const instructions = models.instructions.composeInstructions({
        floor,
        agentType,
        member,
        skills: [{ id: 'test-first', description: 'Write the test first.', userInvocable: false }],
      });

      // Assert
      expect(instructions.split('\n\n').slice(1, 3)).toEqual([
        'Write tests first.',
        '## Your skills\nBefore work a skill covers, read it with the office tool `skills_read` and follow it.\n- test-first: Write the test first.',
      ]);
    });

    it('tells the people of a type whose work repeats to schedule it, last of what the type shares', () => {
      // Act
      const recurrent = models.instructions.composeInstructions({
        floor,
        agentType: { ...agentType, recurrent: true },
        member,
      });
      const once = models.instructions.composeInstructions({ floor, agentType, member });

      // Assert
      expect({
        last: recurrent.includes(`${RECURRENT_SECTION}\n\n${WHO_YOU_ARE}`),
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
