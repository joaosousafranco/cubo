import { anAgentType, aStaffMember } from '../../../../test/builders';
import { answerOracle, testOffice } from '../../../../test/TestOffice';
import { AgentTypeInUseFailure } from '../../models/AgentTypeInUseFailure';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
import { HiddenAgentTypeFailure } from '../../models/HiddenAgentTypeFailure';
import { InvalidAgentTypeFailure } from '../../models/InvalidAgentTypeFailure';
import { RegistryEntryFailure } from '../../models/RegistryEntryFailure';
import { StorageFailure } from '../../models/StorageFailure';
import type { AgentTypesService } from './AgentTypesService';

const STORAGE = new StorageFailure('disk full');
const INPUT = {
  title: 'Security reviewer',
  harnessId: 'harness-1',
  defaultRunMode: 'plan',
} as const;

describe('AgentTypesService', () => {
  describe('happy path', () => {
    it('creates a custom agent type', async () => {
      const office = testOffice();

      const [agentType] = await office.agentTypesService.create(INPUT);
      const [all] = await office.agentTypesService.list();

      expect(agentType).toEqual({
        id: 'type-1',
        title: 'Security reviewer',
        description: '',
        instructions: '',
        harnessId: 'harness-1',
        defaultRunMode: 'plan',
        builtIn: false,
      });
      expect(all).toEqual([anAgentType(), agentType]);
      expect(office.events.ofType('office.changed')).toHaveLength(1);
    });

    it('creates a proposal, stored with who proposed it', async () => {
      // Arrange
      const office = testOffice();
      const proposal = { taskId: 'task-1', taskTitle: 'Grow', name: 'Rita' };

      // Act
      const [agentType] = await office.agentTypesService.create(INPUT, 'floor-1', proposal);

      // Assert
      expect(agentType).toMatchObject({ id: 'type-1', floorId: 'floor-1', proposal });
      expect(office.agentTypes.find('type-1')?.proposal).toEqual(proposal);
    });

    it('updates an agent type', async () => {
      const office = testOffice();

      const [agentType] = await office.agentTypesService.update('software-engineer', {
        ...INPUT,
        title: 'Engineer',
      });

      expect(agentType).toEqual({
        ...anAgentType(),
        title: 'Engineer',
        description: '',
        instructions: '',
        defaultRunMode: 'plan',
      });
    });

    it('removes an agent type nobody has', async () => {
      const office = testOffice({ staff: [] });

      const [, failure] = await office.agentTypesService.remove('software-engineer');

      expect(failure).toBeUndefined();
      expect(office.agentTypes.all()).toEqual([]);
    });
  });

  describe('running sessions', () => {
    const manifest = (title: string) =>
      `---\ntitle: ${title}\ndescription: ${title} work\nharness: harness-1\nrun-mode: plan\n---\n\nWork.`;

    it.each([
      ['creating a type', (service: AgentTypesService) => service.create(INPUT)],
      [
        'updating a type',
        (service: AgentTypesService) => service.update('software-engineer', INPUT),
      ],
      ['removing a type', (service: AgentTypesService) => service.remove('software-engineer')],
      [
        'giving a type a model',
        (service: AgentTypesService) => service.setModel('software-engineer', 'opus'),
      ],
      [
        'mirroring a registry',
        (service: AgentTypesService) => service.mirror('reg-1', [manifest('Reviewer')]),
      ],
      [
        'moving a registry’s types',
        (service: AgentTypesService) => service.refloor('reg-1', ['floor-2']),
      ],
      ['forgetting a registry', (service: AgentTypesService) => service.forget('reg-1')],
    ])('refreshes the instructions of live sessions after %s', async (_, change) => {
      // Arrange
      const office = testOffice({ staff: [] });
      const refresh = vi.spyOn(office.runner, 'refreshInstructions');

      // Act
      await change(office.agentTypesService);

      // Assert
      expect(refresh).toHaveBeenCalledTimes(1);
    });

    it('refreshes nothing when the change fails', async () => {
      // Arrange
      const office = testOffice();
      const refresh = vi.spyOn(office.runner, 'refreshInstructions');

      // Act
      await office.agentTypesService.update('unknown', INPUT);
      await office.agentTypesService.remove('software-engineer');
      await office.agentTypesService.create({ ...INPUT, harnessId: 'nobody' });

      // Assert
      expect(refresh).not.toHaveBeenCalled();
    });
  });

  describe('from its instructions alone', () => {
    it('creates a type the office’s model names, which runs on any harness', async () => {
      // Arrange
      const office = testOffice();

      // Act
      const creating = office.agentTypesService.create({
        instructions: 'Find security holes.',
        defaultRunMode: 'plan',
      });
      await answerOracle(office, 'Title: Security reviewer\nDescription: Finds security holes.');
      const [agentType] = await creating;

      // Assert
      expect(agentType).toEqual({
        id: 'type-1',
        title: 'Security reviewer',
        description: 'Finds security holes.',
        instructions: 'Find security holes.',
        defaultRunMode: 'plan',
        builtIn: false,
      });
    });

    it('moves a type that picked a harness to any harness when an update leaves it out', async () => {
      // Arrange
      const office = testOffice();

      // Act
      const [agentType] = await office.agentTypesService.update('software-engineer', {
        title: 'Engineer',
        defaultRunMode: 'plan',
      });

      // Assert
      expect(agentType && 'harnessId' in agentType).toBe(false);
    });
  });

  describe('saveManifest', () => {
    const TEXT = [
      '---',
      'title: Reviewer',
      'harness: harness-1',
      'run-mode: plan',
      '---',
      '',
      'Read the diff.',
    ].join('\n');

    it('creates a type from an AGENT.md on the floor it is written on, and changes a type it names', async () => {
      // Arrange
      const office = testOffice();

      // Act
      const [created] = await office.agentTypesService.saveManifest(TEXT, undefined, 'floor-1');
      const [changed] = await office.agentTypesService.saveManifest(
        TEXT.replace('Reviewer', 'Engineer'),
        'software-engineer',
      );

      // Assert
      expect({
        created: [created?.title, created?.floorId, created?.instructions],
        changed: changed?.title,
      }).toEqual({
        created: ['Reviewer', 'floor-1', 'Read the diff.'],
        changed: 'Engineer',
      });
    });

    it('leaves the type as it was when the AGENT.md does not read', async () => {
      // Arrange
      const office = testOffice();

      // Act
      const [, failure] = await office.agentTypesService.saveManifest(
        'Read the diff.',
        'software-engineer',
      );

      // Assert
      expect(failure).toBeInstanceOf(InvalidAgentTypeFailure);
      expect(office.agentTypes.find('software-engineer')).toEqual(anAgentType());
    });
  });

  describe('setModel', () => {
    it('gives the type and its people who run the type’s model a new one, and leaves someone with a model of their own', async () => {
      // Arrange
      const office = testOffice({
        agentTypes: [anAgentType({ model: 'tier:pro' })],
        staff: [
          aStaffMember({ id: 'ana', modelId: 'tier:pro' }),
          aStaffMember({ id: 'rui', modelId: 'opus' }),
          aStaffMember({ id: 'eva', agentTypeId: 'reviewer', modelId: 'tier:pro' }),
        ],
      });

      // Act
      const [, failure] = await office.agentTypesService.setModel(
        'software-engineer',
        'tier:standard',
      );

      // Assert
      expect({
        failure,
        type: office.agentTypes.all()[0]?.model,
        people: office.staff.all().map((member) => [member.id, member.modelId]),
        changed: office.events.ofType('office.changed').length,
      }).toEqual({
        failure: undefined,
        type: 'tier:standard',
        people: [
          ['ana', 'tier:standard'],
          ['rui', 'opus'],
          ['eva', 'tier:pro'],
        ],
        changed: 1,
      });
    });

    it('refuses an unknown type', async () => {
      // Arrange
      const office = testOffice();

      // Act
      const [, failure] = await office.agentTypesService.setModel('nope', 'tier:lite');

      // Assert
      expect(failure).toEqual(new AgentTypeNotFoundFailure('nope'));
    });

    it.each([
      ['agentTypes', 'get'],
      ['staff', 'list'],
      ['agentTypes', 'save'],
      ['staff', 'save'],
    ] as const)('reports a storage failure from %s.%s', async (repository, operation) => {
      // Arrange
      const office = testOffice();
      office[repository].failOn(operation, STORAGE);

      // Act
      const [, failure] = await office.agentTypesService.setModel('software-engineer', 'tier:lite');

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });

  describe('error handling', () => {
    it('refuses an invalid agent type or an unknown harness', async () => {
      const office = testOffice();

      const [, invalid] = await office.agentTypesService.create({ ...INPUT, title: '' });
      const [, harness] = await office.agentTypesService.create({ ...INPUT, harnessId: 'nope' });

      expect(invalid).toEqual(
        new InvalidAgentTypeFailure('An agent type needs a title or instructions.'),
      );
      expect(harness).toEqual(new HarnessNotFoundFailure('nope'));
    });

    it('refuses to update or remove an unknown agent type', async () => {
      const office = testOffice();

      const [, update] = await office.agentTypesService.update('nope', INPUT);
      const [, remove] = await office.agentTypesService.remove('nope');

      expect(update).toEqual(new AgentTypeNotFoundFailure('nope'));
      expect(remove).toEqual(new AgentTypeNotFoundFailure('nope'));
    });

    it('refuses invalid changes', async () => {
      const office = testOffice();

      const [, failure] = await office.agentTypesService.update('software-engineer', {
        ...INPUT,
        title: 'x'.repeat(41),
      });

      expect(failure).toEqual(
        new InvalidAgentTypeFailure('An agent type needs a title of 1 to 40 characters.'),
      );
    });

    it('refuses to remove an agent type people have', async () => {
      const office = testOffice();

      const [, failure] = await office.agentTypesService.remove('software-engineer');

      expect(failure).toEqual(new AgentTypeInUseFailure('software-engineer', 1));
    });

    it.each([
      ['harnesses', 'get', 'create'],
      ['agentTypes', 'save', 'create'],
      ['agentTypes', 'get', 'update'],
      ['agentTypes', 'get', 'remove'],
      ['staff', 'list', 'remove'],
      ['agentTypes', 'remove', 'remove'],
    ] as const)(
      'reports a storage failure from %s.%s on %s',
      async (repository, operation, action) => {
        const office = testOffice({ staff: [] });
        office[repository].failOn(operation, STORAGE);

        const [, failure] =
          action === 'create'
            ? await office.agentTypesService.create(INPUT)
            : action === 'update'
              ? await office.agentTypesService.update('software-engineer', INPUT)
              : await office.agentTypesService.remove('software-engineer');

        expect(failure).toEqual(STORAGE);
      },
    );
  });

  describe("a registry's types", () => {
    const manifest = (title: string, harness = 'harness-1') =>
      `---\ntitle: ${title}\ndescription: ${title} work\nharness: ${harness}\nrun-mode: plan\n---\n\nWork.`;

    it('leaves a hidden type as it was: a sync never takes its title, moves it to floors or forgets it', async () => {
      // Arrange
      const hidden = anAgentType({ id: 'floor-director', title: 'Reviewer', hidden: true });
      const office = testOffice({ staff: [], agentTypes: [hidden] });
      const service = office.agentTypesService;

      // Act
      const [mirrored] = await service.mirror('reg-1', [manifest('Reviewer')], ['floor-2']);
      await service.refloor('reg-1', ['floor-3']);
      await service.forget('reg-1');

      // Assert
      expect({
        taken: mirrored?.taken,
        kept: mirrored?.kept,
        type: office.agentTypes.all(),
      }).toEqual({
        taken: ['Reviewer'],
        kept: [],
        type: [hidden],
      });
    });

    it('brings them read-only on its floors, keeps their ids from sync to sync, and leaves out what it cannot take', async () => {
      // Arrange
      const office = testOffice({ staff: [] });
      const service = office.agentTypesService;

      // Act
      const [first] = await service.mirror(
        'reg-1',
        [
          manifest('Reviewer'),
          manifest('software engineer'),
          manifest('Other', 'nope'),
          'not a manifest',
          manifest('Reviewer'),
        ],
        ['floor-1'],
      );
      const [again] = await service.mirror('reg-1', [manifest('Reviewer'), manifest('Tester')]);
      const [types] = await service.list();

      // Assert
      expect({
        first,
        again,
        types: types?.map(({ id, title, registry, floors }) => ({ id, title, registry, floors })),
      }).toEqual({
        first: { kept: ['Reviewer'], taken: ['software engineer', 'Reviewer'], unreadable: 2 },
        again: { kept: ['Reviewer', 'Tester'], taken: [], unreadable: 0 },
        types: [
          {
            id: 'software-engineer',
            title: 'Software Engineer',
            registry: undefined,
            floors: undefined,
          },
          { id: 'type-1', title: 'Reviewer', registry: 'reg-1', floors: undefined },
          { id: 'type-2', title: 'Tester', registry: 'reg-1', floors: undefined },
        ],
      });
    });

    it('brings one with no harness on any harness, and one with no title by its instructions', async () => {
      // Arrange
      const office = testOffice({ staff: [] });

      // Act
      const [result] = await office.agentTypesService.mirror('reg-1', [
        '---\nrun-mode: plan\n---\n\nKeep the changelog. Always.',
      ]);
      const [types] = await office.agentTypesService.list();

      // Assert
      expect({ result, harness: types?.at(-1)?.harnessId }).toEqual({
        result: { kept: ['Keep the changelog'], taken: [], unreadable: 0 },
        harness: undefined,
      });
    });

    it('leaves out a manifest that reads but is not a valid type', async () => {
      // Arrange
      const office = testOffice({ staff: [] });

      // Act
      const [result] = await office.agentTypesService.mirror('reg-1', [manifest('x'.repeat(41))]);

      // Assert
      expect(result).toEqual({ kept: [], taken: [], unreadable: 1 });
    });

    it('keeps a type it no longer has while someone works as it, and moves its types between floors', async () => {
      // Arrange
      const office = testOffice({ staff: [aStaffMember({ agentTypeId: 'type-1' })] });
      const service = office.agentTypesService;
      await service.mirror('reg-1', [manifest('Reviewer'), manifest('Tester')]);

      // Act
      await service.mirror('reg-1', []);
      await service.refloor('reg-1', ['floor-2']);
      const [moved] = await service.list();
      await service.refloor('reg-1');
      const [everywhere] = await service.list();

      // Assert
      expect({
        moved: moved?.map((type) => [type.id, type.floors]),
        everywhere: everywhere?.at(-1)?.floors,
      }).toEqual({
        moved: [
          ['software-engineer', undefined],
          ['type-1', ['floor-2']],
        ],
        everywhere: undefined,
      });
    });

    it('refuses to update, remove, set the model of or save a manifest over a hidden type', async () => {
      // Arrange
      const office = testOffice({ agentTypes: [anAgentType({ id: 'hidden-1', hidden: true })] });
      const service = office.agentTypesService;

      // Act
      const [, updating] = await service.update('hidden-1', INPUT);
      const [, saving] = await service.saveManifest('---\nrun-mode: plan\n---\nText', 'hidden-1');
      const [, modelling] = await service.setModel('hidden-1', 'big');
      const [, removing] = await service.remove('hidden-1');

      // Assert
      const refused = new HiddenAgentTypeFailure('hidden-1');
      expect({ updating, saving, modelling, removing }).toEqual({
        updating: refused,
        saving: refused,
        modelling: refused,
        removing: refused,
      });
    });

    it('refuses to change or remove one, and forgets them only when nobody works as one', async () => {
      // Arrange
      const office = testOffice({ staff: [aStaffMember({ agentTypeId: 'type-1' })] });
      const service = office.agentTypesService;
      await service.mirror('reg-1', [manifest('Reviewer'), manifest('Tester')]);

      // Act
      const [, updating] = await service.update('type-1', INPUT);
      const [, modelling] = await service.setModel('type-1', 'big');
      const [, removing] = await service.remove('type-1');
      const [, busy] = await service.forget('reg-1');
      await office.staff.remove('staff-1');
      const [, forgotten] = await service.forget('reg-1');
      const [types] = await service.list();

      // Assert
      expect({
        updating,
        modelling,
        removing,
        busy,
        forgotten,
        left: types?.map((type) => type.id),
      }).toEqual({
        updating: new RegistryEntryFailure('type-1', 'reg-1'),
        modelling: new RegistryEntryFailure('type-1', 'reg-1'),
        removing: new RegistryEntryFailure('type-1', 'reg-1'),
        busy: new AgentTypeInUseFailure('type-1', 1),
        forgotten: undefined,
        left: ['software-engineer'],
      });
    });

    it.each([
      ['listing the types', 'list', 'mirror'],
      ['listing the harnesses', 'harnesses', 'mirror'],
      ['saving a type', 'save', 'mirror'],
      ['listing the staff', 'staff', 'mirror'],
      ['removing a type', 'remove', 'mirror'],
      ['listing the types to move', 'list', 'refloor'],
      ['saving a moved type', 'save', 'refloor'],
      ['listing the types to forget', 'list', 'forget'],
      ['listing the staff to forget', 'staff', 'forget'],
      ['removing a forgotten type', 'remove', 'forget'],
    ] as const)('reports a storage failure %s', async (_, what, step) => {
      // Arrange
      const office = testOffice({ staff: [] });
      const service = office.agentTypesService;
      await service.mirror('reg-1', [manifest('Reviewer')]);
      if (what === 'harnesses') office.harnesses.failOn('list', STORAGE);
      else if (what === 'staff') office.staff.failOn('list', STORAGE);
      else office.agentTypes.failOn(what, STORAGE);

      // Act
      const [, failure] =
        step === 'mirror'
          ? await service.mirror('reg-1', what === 'save' ? [manifest('Reviewer')] : [])
          : step === 'refloor'
            ? await service.refloor('reg-1', ['floor-1'])
            : await service.forget('reg-1');

      // Assert
      expect(failure).toEqual(STORAGE);
    });
  });
});
