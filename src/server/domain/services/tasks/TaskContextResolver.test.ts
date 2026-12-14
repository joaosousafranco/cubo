import { aFloor, aHarness, anAgentType, aStaffMember, aTask } from '../../../test/builders';
import { InMemoryRepository } from '../../../test/InMemoryRepository';
import type { AgentType } from '../../models/agent-type/AgentType';
import { AgentTypeNotFoundFailure } from '../../models/agent-type/failures/AgentTypeNotFoundFailure';
import type { Floor } from '../../models/floor/Floor';
import { FloorNotFoundFailure } from '../../models/floor/failures/FloorNotFoundFailure';
import { HarnessNotFoundFailure } from '../../models/harness/failures/HarnessNotFoundFailure';
import type { Harness } from '../../models/harness/Harness';
import { StorageFailure } from '../../models/shared/failures/StorageFailure';
import { StaffNotFoundFailure } from '../../models/staff/failures/StaffNotFoundFailure';
import type { StaffMember } from '../../models/staff/StaffMember';
import { TaskContextResolver } from './TaskContextResolver';

const STORAGE = new StorageFailure('disk full');

function resolver(
  options: { floors?: Floor[]; staff?: StaffMember[]; agentTypes?: AgentType[]; harnesses?: Harness[] } = {},
) {
  const repositories = {
    floors: new InMemoryRepository(options.floors ?? [aFloor()]),
    staff: new InMemoryRepository(options.staff ?? [aStaffMember()]),
    agentTypes: new InMemoryRepository(options.agentTypes ?? [anAgentType()]),
    harnesses: new InMemoryRepository(options.harnesses ?? [aHarness()]),
  };
  const { floors, staff, agentTypes, harnesses } = repositories;
  return { repositories, contexts: new TaskContextResolver(floors, staff, agentTypes, harnesses) };
}

describe('TaskContextResolver', () => {
  describe('happy path', () => {
    it('finds everything a task needs to run', async () => {
      const { contexts } = resolver();

      const [context] = await contexts.resolve(aTask());

      expect(context).toEqual({
        floor: aFloor(),
        department: aFloor().departments[0],
        member: aStaffMember(),
        agentType: anAgentType(),
        agentTypes: [anAgentType()],
        harness: aHarness(),
        subTask: false,
      });
    });

    it('tells a sub-task it is one', async () => {
      // Arrange
      const { contexts } = resolver();

      // Act
      const [context] = await contexts.resolve(aTask({ parentTaskId: 'task-0' }));

      // Assert
      expect(context!.subTask).toBe(true);
    });

    it('runs without a department when it was removed', async () => {
      const { contexts } = resolver({ floors: [aFloor({ departments: [] })] });

      const [context] = await contexts.resolve(aTask());

      expect(context!.department).toBeUndefined();
    });
  });

  describe('error handling', () => {
    it.each([
      ['floor', { floors: [] }, new FloorNotFoundFailure('floor-1')],
      ['agent type', { agentTypes: [] }, new AgentTypeNotFoundFailure('software-engineer')],
      ['harness', { harnesses: [] }, new HarnessNotFoundFailure('harness-1')],
    ])('reports a missing %s', async (_, options, expected) => {
      const { contexts } = resolver(options);

      const [, failure] = await contexts.resolve(aTask());

      expect(failure).toEqual(expected);
    });

    it('reports nobody for a task still waiting for its person', async () => {
      // Arrange
      const { contexts } = resolver();

      // Act
      const [, failure] = await contexts.resolve(aTask({ staffId: undefined }));

      // Assert
      expect(failure).toEqual(new StaffNotFoundFailure(''));
    });

    it.each(['floors', 'staff', 'agentTypes', 'harnesses'] as const)(
      'reports a storage failure from %s',
      async (name) => {
        const { contexts, repositories } = resolver();
        repositories[name].failOn('get', STORAGE);

        const [, failure] = await contexts.resolve(aTask());

        expect(failure).toEqual(STORAGE);
      },
    );

    it('reports a storage failure listing the agent types', async () => {
      // Arrange
      const { contexts, repositories } = resolver();
      repositories.agentTypes.failOn('list', STORAGE);

      // Act
      const [, failure] = await contexts.resolve(aTask());

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });

  it('gives the task the library’s skills its agent type uses, and none when it uses none', async () => {
    // Arrange
    const { floors, staff, agentTypes, harnesses } = resolver().repositories;
    const skill = {
      id: 'test-first',
      description: 'Write the test first.',
      userInvocable: false,
      text: 'x',
      builtIn: false,
      createdAt: 'now',
      updatedAt: 'now',
    };
    const withSkills = new TaskContextResolver(floors, staff, agentTypes, harnesses, { forType: () => [skill] });
    const without = new TaskContextResolver(floors, staff, agentTypes, harnesses, { forType: () => [] });

    // Act
    const [context] = await withSkills.resolve(aTask());
    const [none] = await without.resolve(aTask());

    // Assert
    expect([context?.skills, none && 'skills' in none]).toEqual([[skill], false]);
  });

  it('leaves out the skills the floor’s library does not have', async () => {
    // Arrange
    const { floors, staff, agentTypes, harnesses } = resolver().repositories;
    const skill = (id: string, floorIds?: string[]) => ({
      id,
      description: id,
      userInvocable: false,
      text: 'x',
      builtIn: false,
      createdAt: 'now',
      updatedAt: 'now',
      ...(floorIds ? { floors: floorIds } : {}),
    });
    const given = [skill('everywhere'), skill('here', ['floor-1']), skill('elsewhere', ['floor-2'])];
    const resolving = new TaskContextResolver(floors, staff, agentTypes, harnesses, { forType: () => given });

    // Act
    const [context] = await resolving.resolve(aTask());

    // Assert
    expect(context?.skills?.map((one) => one.id)).toEqual(['everywhere', 'here']);
  });
});

describe('TaskContextResolver on a floor that removed a built-in skill', () => {
  it('leaves the removed skill out of what the task’s person gets', async () => {
    // Arrange
    const { staff, agentTypes, harnesses } = resolver().repositories;
    const floors = new InMemoryRepository([aFloor({ hiddenSkills: ['quality-gate'] })]);
    const skill = (id: string) => ({
      id,
      description: id,
      userInvocable: false,
      text: 'x',
      builtIn: true,
      createdAt: 'now',
      updatedAt: 'now',
    });
    const resolving = new TaskContextResolver(floors, staff, agentTypes, harnesses, {
      forType: () => [skill('quality-gate'), skill('delegate-work')],
    });

    // Act
    const [context] = await resolving.resolve(aTask());

    // Assert
    expect(context?.skills?.map((one) => one.id)).toEqual(['delegate-work']);
  });
});
