import { aFloor, aStaffMember, aTask } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { TEST_NOW } from '../../../../test/TestSystem';
import type { Connector } from '../../models/Connector';
import type { Floor } from '../../models/Floor';
import type { Playbook } from '../../models/Playbook';
import type { Rule } from '../../models/Rule';
import type { StaffMember } from '../../models/StaffMember';
import { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { AgentTypeMoves } from './AgentTypeMoves';

const models = new TestModels();

const STORAGE = new StorageFailure('disk full');

function references() {
  return {
    staff: new InMemoryRepository<StaffMember>([
      aStaffMember({ agentTypeId: 'tester' }),
      aStaffMember({ id: 'staff-2', agentTypeId: 'designer' }),
    ]),
    floors: new InMemoryRepository<Floor>([aFloor({ hiddenTypes: ['tester'] })]),
    tasks: new InMemoryRepository<Task>([aTask({ agentTypeId: 'tester' })]),
    rules: new InMemoryRepository<Rule>([
      {
        id: 'rule-1',
        kind: 'instruction',
        title: 'Tests',
        text: 'Write tests.',
        agentTypeId: 'tester',
        builtIn: false,
        createdAt: TEST_NOW,
      },
    ]),
    connectors: new InMemoryRepository<Connector>([
      {
        id: 'conn-1',
        name: 'Issues',
        kind: 'openapi',
        address: 'https://issues.example/openapi.json',
        signIn: { kind: 'none' },
        writes: 'off',
        agentTypeIds: ['tester'],
        operations: [],
        createdAt: TEST_NOW,
      },
    ]),
    playbooks: new InMemoryRepository<Playbook>([
      {
        id: 'check',
        title: 'Check',
        description: 'Check it.',
        floors: 'any',
        sendBack: 1,
        steps: [
          { title: 'Test', who: { kind: 'agentType', agentTypeId: 'tester' }, instructions: '' },
        ],
        text: '---\nname: check\ntitle: Check\ndescription: Check it.\n---\n\n## Test\nWho: tester\n',
        builtIn: true,
        createdAt: TEST_NOW,
        updatedAt: TEST_NOW,
      },
    ]),
  };
}

const MOVES = new Map([['tester', 'automation-qa']]);

function movesOver(repos: ReturnType<typeof references>): AgentTypeMoves {
  return new AgentTypeMoves(
    repos.staff,
    repos.floors,
    repos.tasks,
    repos.rules,
    repos.connectors,
    repos.playbooks,
    models.typeMover,
  );
}

describe('AgentTypeMoves', () => {
  it('moves everything that names a type that moved, and saves only what changed', async () => {
    // Arrange
    const repos = references();
    const untouched = repos.staff.all()[1];

    // Act
    const [, failure] = await movesOver(repos).apply(MOVES);

    // Assert
    expect({
      failure,
      staff: repos.staff.all().map((member) => member.agentTypeId),
      sameDesigner: repos.staff.all()[1] === untouched,
      hidden: repos.floors.all()[0]?.hiddenTypes,
      task: repos.tasks.all()[0]?.agentTypeId,
      rule: repos.rules.all()[0]?.agentTypeId,
      connector: repos.connectors.all()[0]?.agentTypeIds,
      playbook: repos.playbooks.all()[0]?.text.endsWith('Who: automation-qa\n'),
    }).toEqual({
      failure: undefined,
      staff: ['automation-qa', 'designer'],
      sameDesigner: true,
      hidden: ['automation-qa'],
      task: 'automation-qa',
      rule: 'automation-qa',
      connector: ['automation-qa'],
      playbook: true,
    });
  });

  it('does nothing when no type moved', async () => {
    // Arrange
    const repos = references();
    repos.staff.failOn('list', STORAGE);

    // Act
    const [, failure] = await movesOver(repos).apply(new Map());

    // Assert
    expect(failure).toBeUndefined();
  });

  it.each([
    ['list', 'tasks'],
    ['save', 'playbooks'],
  ] as const)('reports a storage failure from %s on %s', async (operation, repository) => {
    // Arrange
    const repos = references();
    repos[repository].failOn(operation, STORAGE);

    // Act
    const [, failure] = await movesOver(repos).apply(MOVES);

    // Assert
    expect(failure).toEqual(STORAGE);
  });
});
