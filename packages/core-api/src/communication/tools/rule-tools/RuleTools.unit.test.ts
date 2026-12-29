import { Fail, mock } from '@jsfsi-core/ts-crossplatform';
import { aFloor, aStaffMember, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import { OfficeAddresses } from '../../../domain/models/OfficeAddresses';
import type { Rule } from '../../../domain/models/Rule';
import type { StaffMember } from '../../../domain/models/StaffMember';
import { StorageFailure } from '../../../domain/models/StorageFailure';
import type { MachineAddresses } from '../../../domain/ports/MachineAddresses';
import { RulesService } from '../../../domain/services/rules-service/RulesService';
import type { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
import { RuleTools } from './RuleTools';

const models = new TestModels();

function setup(staff: StaffMember[] = [aStaffMember()]) {
  const repository = new InMemoryRepository<Rule>();
  const rules = new RulesService(
    repository,
    new InMemoryRepository([aFloor()]),
    new RecordingEvents(),
    new SequentialIds(),
    new FixedClock(),
    models.ruleMatching,
    models.taskLifecycle,
    { isWindows: () => false, isMac: () => false },
    new OfficeAddresses(mock<MachineAddresses>({ addresses: () => [] })),
  );
  const tasks = new Map([
    ['task-1', aTask()],
    ['task-2', aTask({ id: 'task-2', staffId: undefined })],
  ]);
  const [propose] = new RuleTools(
    rules,
    mock<TaskJournal>({ get: (id: string) => tasks.get(id) }),
    new InMemoryRepository(staff),
  ).tools();
  return { rules, repository, propose: propose! };
}

describe('RuleTools', () => {
  it('proposes a floor rule that waits for the user, for everyone or for the person’s type', async () => {
    // Arrange
    const { rules, propose } = setup();

    // Act
    const replies = [
      await propose.call({ taskId: 'task-1' }, { title: 'Docs', rule: 'Write docs.' }),
      await propose.call(
        { taskId: 'task-2' },
        { title: 'Tests', rule: 'Write tests.', forMyTypeOnly: true },
      ),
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
