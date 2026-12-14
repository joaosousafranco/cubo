import { Fail } from '@jsfsi-core/ts-crossplatform';

import type { Rule } from '../../domain/models/rule/Rule';
import { StorageFailure } from '../../domain/models/shared/failures/StorageFailure';
import type { StaffMember } from '../../domain/models/staff/StaffMember';
import { RulesService } from '../../domain/services/rules/RulesService';
import { aFloor, aStaffMember, aTask } from '../../test/builders';
import { InMemoryRepository } from '../../test/InMemoryRepository';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../test/TestSystem';
import { ruleTools } from './RuleTools';

function setup(staff: StaffMember[] = [aStaffMember()]) {
  const repository = new InMemoryRepository<Rule>();
  const rules = new RulesService(
    repository,
    new InMemoryRepository([aFloor()]),
    new RecordingEvents(),
    new SequentialIds('rule'),
    new FixedClock(),
  );
  const tasks = new Map([
    ['task-1', aTask()],
    ['task-2', aTask({ id: 'task-2', staffId: undefined })],
  ]);
  const [propose] = ruleTools(rules, { get: (id) => tasks.get(id) }, new InMemoryRepository(staff));
  return { rules, repository, propose: propose! };
}

describe('ruleTools', () => {
  it('proposes a floor rule that waits for the user, for everyone or for the person’s type', async () => {
    // Arrange
    const { rules, propose } = setup();

    // Act
    const replies = [
      await propose.call({ taskId: 'task-1' }, { title: 'Docs', rule: 'Write docs.' }),
      await propose.call({ taskId: 'task-2' }, { title: 'Tests', rule: 'Write tests.', forMyTypeOnly: true }),
    ];

    // Assert
    expect({ replies, rules: rules.list().filter((rule) => !rule.builtIn) }).toEqual({
      replies: [
        {
          text: 'Proposed the rule "Docs". It applies once the user says yes in the attention center.',
          isError: false,
        },
        {
          text: 'Proposed the rule "Tests". It applies once the user says yes in the attention center.',
          isError: false,
        },
      ],
      rules: [
        {
          id: 'rule-1',
          kind: 'instruction',
          title: 'Docs',
          text: 'Write docs.',
          floorId: 'floor-1',
          proposedBy: { name: 'Rita', taskId: 'task-1' },
          suggested: true,
          builtIn: false,
          createdAt: TEST_NOW,
        },
        {
          id: 'rule-2',
          kind: 'instruction',
          title: 'Tests',
          text: 'Write tests.',
          floorId: 'floor-1',
          agentTypeId: 'software-engineer',
          proposedBy: { name: 'A colleague', taskId: 'task-2' },
          suggested: true,
          builtIn: false,
          createdAt: TEST_NOW,
        },
      ],
    });
  });

  it('refuses for a task that is gone, an invalid rule, and one it cannot save', async () => {
    // Arrange
    const { propose } = setup();
    const failing = setup();
    failing.rules.add = async () => Fail(new StorageFailure(new Error('disk')));

    // Act
    const replies = [
      await propose.call({ taskId: 'nope' }, { title: 'Docs', rule: 'Write docs.' }),
      await propose.call({ taskId: 'task-1' }, { title: ' ', rule: 'Write docs.' }),
      await failing.propose.call({ taskId: 'task-1' }, { title: 'Docs', rule: 'Write docs.' }),
    ];

    // Assert
    expect(replies).toEqual([
      { text: 'This task is gone.', isError: true },
      { text: "Not proposed: A rule's title has 1 to 80 characters.", isError: true },
      { text: 'Not proposed: The office could not save it.', isError: true },
    ]);
  });
});
