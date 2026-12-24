import { Fail, mock } from '@jsfsi-core/ts-crossplatform';
import { aFloor, anAgentType, aStaffMember } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import type { AgentType } from '../../models/AgentType';
import { AgentTypeInUseFailure } from '../../models/AgentTypeInUseFailure';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import type { Harness } from '../../models/Harness';
import { HiddenAgentTypeFailure } from '../../models/HiddenAgentTypeFailure';
import { RegistryEntryFailure } from '../../models/RegistryEntryFailure';
import type { Skill } from '../../models/Skill';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import type { SkillSource } from '../../models/SkillSource';
import { SkillSourceNotFoundFailure } from '../../models/SkillSourceNotFoundFailure';
import type { StaffMember } from '../../models/StaffMember';
import { StorageFailure } from '../../models/StorageFailure';
import type { SkillSourceReader } from '../../ports/SkillSourceReader';
import type { AgentTypeNamer } from '../agent-type-namer/AgentTypeNamer';
import { AgentTypesService } from '../agent-types-service/AgentTypesService';
import { SkillLibrary } from '../skill-library/SkillLibrary';
import { SkillSources } from '../skill-sources/SkillSources';
import type { TaskRunner } from '../task-runner/TaskRunner';
import { FloorLibraryService } from './FloorLibraryService';

const models = new TestModels();

const aSkill = (id: string, floors?: string[]): Skill => ({
  id,
  description: `What ${id} does.`,
  userInvocable: false,
  text: `---\nname: ${id}\ndescription: What ${id} does.\n---\nDo ${id}.`,
  builtIn: false,
  createdAt: TEST_NOW,
  updatedAt: TEST_NOW,
  ...(floors ? { floors } : {}),
});

const aSource = (id: string, floors?: string[]): SkillSource => ({
  id,
  kind: 'git',
  url: `https://example.com/${id}.git`,
  addedAt: TEST_NOW,
  ...(floors ? { floors } : {}),
});

async function setup({
  types = [anAgentType()],
  staff = [] as StaffMember[],
  skills = [] as Skill[],
  sources = [] as SkillSource[],
  floors = [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })],
} = {}) {
  const floorRepository = new InMemoryRepository<Floor>(floors);
  const agentTypes = new InMemoryRepository<AgentType>(types);
  const staffRepository = new InMemoryRepository<StaffMember>(staff);
  const events = new RecordingEvents();
  const refreshes: string[] = [];
  const runner = mock<TaskRunner>({
    refreshInstructions: async () => void refreshes.push('refreshed'),
  });
  const skillRecords = new InMemoryRepository<Skill>(skills);
  const library = new SkillLibrary(
    skillRecords,
    agentTypes,
    events,
    new FixedClock(),
    models.skillFiles,
    models.fingerprint,
    runner,
  );
  await library.load();
  const ids = new SequentialIds();
  const sourceRecords = new InMemoryRepository<SkillSource>(sources);
  const skillSources = new SkillSources(
    sourceRecords,
    mock<SkillSourceReader>(),
    library,
    events,
    ids,
    new FixedClock(),
    agentTypes,
    new AgentTypesService(
      agentTypes,
      new InMemoryRepository<Harness>(),
      staffRepository,
      events,
      ids,
      mock<AgentTypeNamer>(),
      models.agentTypeRules,
      models.agentManifest,
      models.typeIdentityReading,
      runner,
    ),
    models.skillSourceRefs,
    models.registryPage,
    models.repositorySkills,
  );
  await skillSources.load();
  const service = new FloorLibraryService(
    floorRepository,
    agentTypes,
    staffRepository,
    library,
    skillSources,
    events,
    ids,
    models.floorLibrary,
    runner,
  );
  return {
    service,
    floors: floorRepository,
    agentTypes,
    staff: staffRepository,
    library,
    skillRecords,
    skillSources,
    sourceRecords,
    events,
    refreshes,
  };
}

const storageFailure = new StorageFailure('disk full');

describe('FloorLibraryService', () => {
  describe('running sessions', () => {
    it.each([
      [
        'taking a skill off a floor',
        (service: FloorLibraryService) => service.removeSkill('review', 'floor-1'),
      ],
      [
        'giving a skill to a floor',
        (service: FloorLibraryService) => service.copySkill('plan', 'floor-1'),
      ],
      [
        'copying a type to a floor',
        (service: FloorLibraryService) => service.copyType('builder', 'floor-2'),
      ],
      [
        'taking a type off a floor',
        (service: FloorLibraryService) => service.removeType('builder', 'floor-2'),
      ],
      ['a floor closing', (service: FloorLibraryService) => service.leaveFloor('floor-2')],
    ])('refreshes the instructions of live sessions after %s', async (_, change) => {
      // Arrange
      const { service, refreshes } = await setup({
        skills: [aSkill('review'), aSkill('plan')],
        types: [anAgentType({ id: 'builder' })],
        floors: [aFloor({ hiddenSkills: ['plan'] }), aFloor({ id: 'floor-2' })],
      });

      // Act
      await change(service);

      // Assert
      expect(refreshes.length).toBeGreaterThanOrEqual(1);
    });

    it('refreshes nothing when a change is refused', async () => {
      // Arrange
      const { service, refreshes } = await setup();

      // Act
      await service.removeSkill('nope', 'floor-1');
      await service.removeType('nope', 'floor-1');

      // Assert
      expect(refreshes).toEqual([]);
    });
  });

  describe('removing a type', () => {
    it('removes an office-wide type from the one floor, and deletes a floor’s own', async () => {
      // Arrange
      const { service, floors, agentTypes, events } = await setup({
        types: [anAgentType({ id: 'builder' }), anAgentType({ id: 'mine', floorId: 'floor-1' })],
        staff: [aStaffMember({ agentTypeId: 'builder', floorId: 'floor-2' })],
      });

      // Act
      const results = [
        await service.removeType('builder', 'floor-1'),
        await service.removeType('mine', 'floor-1'),
      ];

      // Assert
      expect({
        failures: results.map(([, failure]) => failure),
        hidden: floors.find('floor-1')?.hiddenTypes,
        types: agentTypes.all().map((type) => type.id),
        published: events.events.length,
      }).toEqual({
        failures: [undefined, undefined],
        hidden: ['builder'],
        types: ['builder'],
        published: 2,
      });
    });

    it('refuses while someone on the floor works as it, or when the floor does not have it', async () => {
      // Arrange
      const { service } = await setup({
        types: [anAgentType({ id: 'builder' }), anAgentType({ id: 'theirs', floorId: 'floor-2' })],
        staff: [aStaffMember({ agentTypeId: 'builder', floorId: 'floor-1' })],
      });

      // Act
      const failures = [
        (await service.removeType('builder', 'floor-1'))[1],
        (await service.removeType('theirs', 'floor-1'))[1],
        (await service.removeType('gone', 'floor-1'))[1],
        (await service.removeType('builder', 'floor-9'))[1],
      ];

      // Assert
      expect(failures.map((failure) => failure?.constructor)).toEqual([
        AgentTypeInUseFailure,
        AgentTypeNotFoundFailure,
        AgentTypeNotFoundFailure,
        FloorNotFoundFailure,
      ]);
    });

    it('refuses to take a hidden type off a floor', async () => {
      // Arrange
      const { service, floors } = await setup({
        types: [anAgentType({ id: 'floor-director', hidden: true })],
      });

      // Act
      const [, failure] = await service.removeType('floor-director', 'floor-1');

      // Assert
      expect({ failure, hiddenTypes: floors.find('floor-1')?.hiddenTypes }).toEqual({
        failure: new HiddenAgentTypeFailure('floor-director'),
        hiddenTypes: undefined,
      });
    });

    it('says when it cannot read or save', async () => {
      // Arrange
      const reading = await setup();
      reading.floors.failOn('get', storageFailure);
      const typing = await setup();
      typing.agentTypes.failOn('get', storageFailure);
      const staffing = await setup();
      staffing.staff.failOn('list', storageFailure);
      const saving = await setup();
      saving.floors.failOn('save', storageFailure);

      // Act
      const failures = [
        (await reading.service.removeType('software-engineer', 'floor-1'))[1],
        (await typing.service.removeType('software-engineer', 'floor-1'))[1],
        (await staffing.service.removeType('software-engineer', 'floor-1'))[1],
        (await saving.service.removeType('software-engineer', 'floor-1'))[1],
      ];

      // Assert
      expect(failures).toEqual([storageFailure, storageFailure, storageFailure, storageFailure]);
    });
  });

  describe('removing a skill', () => {
    it('removes an office-wide skill from the one floor, and the floor’s own types lose it', async () => {
      // Arrange
      const { service, floors, agentTypes, library } = await setup({
        skills: [aSkill('review')],
        types: [
          anAgentType({ id: 'builder', skills: ['review'] }),
          anAgentType({ id: 'mine', floorId: 'floor-1', skills: ['review', 'plan'] }),
        ],
      });

      // Act
      const [, failure] = await service.removeSkill('review', 'floor-1');

      // Assert
      expect({
        failure,
        hidden: floors.find('floor-1')?.hiddenSkills,
        skills: agentTypes.all().map((type) => [type.id, type.skills]),
        kept: library.get('review')?.id,
      }).toEqual({
        failure: undefined,
        hidden: ['review'],
        skills: [
          ['builder', ['review']],
          ['mine', ['plan']],
        ],
        kept: 'review',
      });
    });

    it('takes a shared skill from the one floor, and deletes one no other floor has', async () => {
      // Arrange
      const { service, library } = await setup({
        skills: [aSkill('shared', ['floor-1', 'floor-2']), aSkill('own', ['floor-1'])],
      });

      // Act
      const failures = [
        (await service.removeSkill('shared', 'floor-1'))[1],
        (await service.removeSkill('own', 'floor-1'))[1],
      ];

      // Assert
      expect({ failures, shared: library.get('shared')?.floors, own: library.get('own') }).toEqual({
        failures: [undefined, undefined],
        shared: ['floor-2'],
        own: undefined,
      });
    });

    it('refuses a skill the floor does not have, or a floor that is gone, and says when it cannot save', async () => {
      // Arrange
      const { service } = await setup({ skills: [aSkill('theirs', ['floor-2'])] });
      const listing = await setup({ skills: [aSkill('review')] });
      listing.agentTypes.failOn('list', storageFailure);
      const saving = await setup({ skills: [aSkill('review')] });
      saving.floors.failOn('save', storageFailure);

      // Act
      const failures = [
        (await service.removeSkill('theirs', 'floor-1'))[1],
        (await service.removeSkill('gone', 'floor-1'))[1],
        (await service.removeSkill('theirs', 'floor-9'))[1],
        (await listing.service.removeSkill('review', 'floor-1'))[1],
        (await saving.service.removeSkill('review', 'floor-1'))[1],
      ];

      // Assert
      expect(failures.map((failure) => failure?.constructor)).toEqual([
        SkillNotFoundFailure,
        SkillNotFoundFailure,
        FloorNotFoundFailure,
        StorageFailure,
        StorageFailure,
      ]);
    });

    it('says when a type that loses it cannot be saved', async () => {
      // Arrange
      const { service, agentTypes } = await setup({
        skills: [aSkill('review')],
        types: [anAgentType({ id: 'mine', floorId: 'floor-1', skills: ['review'] })],
      });
      agentTypes.failOn('save', storageFailure);

      // Act
      const [, failure] = await service.removeSkill('review', 'floor-1');

      // Assert
      expect(failure).toBe(storageFailure);
    });
  });

  describe('copying a type', () => {
    it('copies a type to another floor with the skills it uses that the floor lacks', async () => {
      // Arrange
      const { service, agentTypes, floors, library } = await setup({
        floors: [aFloor(), aFloor({ id: 'floor-2', hiddenSkills: ['review', 'other'] })],
        skills: [aSkill('review'), aSkill('own', ['floor-1']), aSkill('plan')],
        types: [
          anAgentType({
            id: 'mine',
            floorId: 'floor-1',
            skills: ['review', 'own', 'plan', 'gone'],
          }),
        ],
      });

      // Act
      const [copy] = await service.copyType('mine', 'floor-2');

      // Assert
      expect({
        copy: {
          id: copy?.id,
          floorId: copy?.floorId,
          builtIn: copy?.builtIn,
          skills: copy?.skills,
        },
        stored: agentTypes.find('copy-1')?.floorId,
        hidden: floors.find('floor-2')?.hiddenSkills,
        own: library.get('own')?.floors,
      }).toEqual({
        copy: {
          id: 'copy-1',
          floorId: 'floor-2',
          builtIn: false,
          skills: ['review', 'own', 'plan', 'gone'],
        },
        stored: 'floor-2',
        hidden: ['other'],
        own: ['floor-1', 'floor-2'],
      });
    });

    it('copies a built-in as the floor’s own, leaving the floor as it was when it lacks nothing', async () => {
      // Arrange
      const { service, floors } = await setup({
        types: [anAgentType({ id: 'builder', builtIn: true })],
      });

      // Act
      const [copy] = await service.copyType('builder', 'floor-2');

      // Assert
      expect({
        builtIn: copy?.builtIn,
        floorId: copy?.floorId,
        floor: floors.find('floor-2')?.hiddenSkills,
      }).toEqual({
        builtIn: false,
        floorId: 'floor-2',
        floor: undefined,
      });
    });

    it('refuses a type that is gone or written for one task, or a floor that is gone, and says when it cannot save', async () => {
      // Arrange
      const { service } = await setup({
        types: [anAgentType({ id: 'once', temporary: true }), anAgentType()],
      });
      const reading = await setup();
      reading.agentTypes.failOn('get', storageFailure);
      const saving = await setup();
      saving.agentTypes.failOn('save', storageFailure);
      const unhiding = await setup({
        floors: [aFloor(), aFloor({ id: 'floor-2', hiddenSkills: ['review'] })],
        skills: [aSkill('review')],
        types: [anAgentType({ id: 'builder', skills: ['review'] })],
      });
      unhiding.floors.failOn('save', storageFailure);

      // Act
      const failures = [
        (await service.copyType('gone', 'floor-2'))[1],
        (await service.copyType('once', 'floor-2'))[1],
        (await service.copyType('software-engineer', 'floor-9'))[1],
        (await reading.service.copyType('software-engineer', 'floor-2'))[1],
        (await saving.service.copyType('software-engineer', 'floor-2'))[1],
        (await unhiding.service.copyType('builder', 'floor-2'))[1],
      ];

      // Assert
      expect(failures.map((failure) => failure?.constructor)).toEqual([
        AgentTypeNotFoundFailure,
        AgentTypeNotFoundFailure,
        FloorNotFoundFailure,
        StorageFailure,
        StorageFailure,
        StorageFailure,
      ]);
    });
  });

  describe('copying a hidden type', () => {
    it('treats a hidden type as not found', async () => {
      // Arrange
      const { service } = await setup({
        types: [anAgentType({ id: 'floor-director', hidden: true }), anAgentType()],
      });

      // Act
      const [, failure] = await service.copyType('floor-director', 'floor-2');

      // Assert
      expect(failure).toEqual(new AgentTypeNotFoundFailure('floor-director'));
    });
  });

  describe('copying a skill', () => {
    it('gives a shared skill to another floor, unhides an office-wide one, and leaves one the floor has', async () => {
      // Arrange
      const { service, library, floors } = await setup({
        skills: [
          aSkill('own', ['floor-1']),
          aSkill('wide'),
          aSkill('both', ['floor-1', 'floor-2']),
        ],
        floors: [
          aFloor(),
          aFloor({ id: 'floor-2', name: 'billing', hiddenSkills: ['wide', 'other'] }),
        ],
      });

      // Act
      const results = [
        await service.copySkill('own', 'floor-2'),
        await service.copySkill('wide', 'floor-2'),
        await service.copySkill('both', 'floor-2'),
      ];

      // Assert
      expect({
        failures: results.map(([, failure]) => failure),
        own: library.get('own')?.floors,
        hidden: floors.find('floor-2')?.hiddenSkills,
      }).toEqual({
        failures: [undefined, undefined, undefined],
        own: ['floor-1', 'floor-2'],
        hidden: ['other'],
      });
    });

    it('refuses a skill or floor that is gone, and says when it cannot save', async () => {
      // Arrange
      const { service, floors } = await setup({
        skills: [aSkill('wide')],
        floors: [aFloor({ hiddenSkills: ['wide'] })],
      });
      const [, gone] = await service.copySkill('gone', 'floor-1');
      const [, noFloor] = await service.copySkill('wide', 'floor-9');
      floors.failOn('save', storageFailure);

      // Act
      const [, failure] = await service.copySkill('wide', 'floor-1');

      // Assert
      expect([gone, noFloor, failure]).toEqual([
        new SkillNotFoundFailure('gone'),
        new FloorNotFoundFailure('floor-9'),
        storageFailure,
      ]);
    });
  });

  describe('leaving a floor', () => {
    it('removes its own agent types, even while its people still work as them', async () => {
      // Arrange
      const { service, agentTypes, events } = await setup({
        types: [
          anAgentType({ id: 'builder' }),
          anAgentType({ id: 'mine', floorId: 'floor-1' }),
          anAgentType({ id: 'theirs', floorId: 'floor-2' }),
        ],
        staff: [aStaffMember({ agentTypeId: 'mine', floorId: 'floor-1' })],
      });

      // Act
      const [, failure] = await service.leaveFloor('floor-1');

      // Assert
      expect({
        failure,
        types: agentTypes.all().map((type) => type.id),
        changed: events.ofType('office.changed').length > 0,
      }).toEqual({ failure: undefined, types: ['builder', 'theirs'], changed: true });
    });

    it('takes the floor out of shared skills', async () => {
      // Arrange
      const { service, library } = await setup({
        skills: [aSkill('shared', ['floor-1', 'floor-2'])],
      });

      // Act
      const [, failure] = await service.leaveFloor('floor-1');

      // Assert
      expect({ failure, floors: library.get('shared')?.floors }).toEqual({
        failure: undefined,
        floors: ['floor-2'],
      });
    });

    it('removes a skill only that floor had, and the types that used it lose it', async () => {
      // Arrange
      const { service, library, agentTypes } = await setup({
        types: [anAgentType({ id: 'builder', skills: ['alone', 'other'] })],
        skills: [aSkill('alone', ['floor-1']), aSkill('other')],
      });

      // Act
      const [, failure] = await service.leaveFloor('floor-1');

      // Assert
      expect({
        failure,
        skills: library.list().map((skill) => skill.id),
        builder: agentTypes.find('builder')?.skills,
      }).toEqual({ failure: undefined, skills: ['other'], builder: ['other'] });
    });

    it('removes a skill source only that floor had with its skills and types, and takes it out of shared ones', async () => {
      // Arrange
      const { service, library, agentTypes, skillSources } = await setup({
        types: [
          anAgentType({ id: 'alone-type', registry: 'src-1', floors: ['floor-1'] }),
          anAgentType({ id: 'shared-type', registry: 'src-2', floors: ['floor-1', 'floor-2'] }),
        ],
        sources: [aSource('src-1', ['floor-1']), aSource('src-2', ['floor-1', 'floor-2'])],
      });
      library.mirror('src-1', [{ text: aSkill('alone').text, files: [] }], ['floor-1']);
      library.mirror('src-2', [{ text: aSkill('shared').text, files: [] }], ['floor-1', 'floor-2']);

      // Act
      const [, failure] = await service.leaveFloor('floor-1');

      // Assert
      expect({
        failure,
        sources: skillSources.list().map((source) => [source.id, source.floors]),
        skills: library.list().map((skill) => [skill.id, skill.floors]),
        types: agentTypes.all().map((type) => [type.id, type.floors]),
      }).toEqual({
        failure: undefined,
        sources: [['src-2', ['floor-2']]],
        skills: [['shared', ['floor-2']]],
        types: [['shared-type', ['floor-2']]],
      });
    });

    it('keeps a source on no floor while people of another floor work as its types', async () => {
      // Arrange
      const { service, agentTypes, skillSources } = await setup({
        types: [anAgentType({ id: 'reviewer', registry: 'src-1', floors: ['floor-1'] })],
        staff: [aStaffMember({ agentTypeId: 'reviewer', floorId: 'floor-2' })],
        sources: [aSource('src-1', ['floor-1'])],
      });

      // Act
      const [, failure] = await service.leaveFloor('floor-1');

      // Assert
      expect({
        failure,
        sources: skillSources.list().map((source) => [source.id, source.floors]),
        types: agentTypes.all().map((type) => [type.id, type.floors]),
      }).toEqual({
        failure: undefined,
        sources: [['src-1', []]],
        types: [['reviewer', []]],
      });
    });

    it('takes the floor out of a registry’s entries whose source is gone, removing those none is left on', async () => {
      // Arrange
      const { service, agentTypes, library } = await setup({
        types: [
          anAgentType({ id: 'alone', registry: 'gone', floors: ['floor-1'] }),
          anAgentType({ id: 'shared', registry: 'gone', floors: ['floor-1', 'floor-2'] }),
        ],
      });
      library.mirror('gone', [{ text: aSkill('lint').text, files: [] }], ['floor-1']);
      library.mirror(
        'gone-too',
        [{ text: aSkill('format').text, files: [] }],
        ['floor-1', 'floor-2'],
      );

      // Act
      const [, failure] = await service.leaveFloor('floor-1');

      // Assert
      expect({
        failure,
        types: agentTypes.all().map((type) => [type.id, type.floors]),
        skills: library.list().map((skill) => [skill.id, skill.floors]),
      }).toEqual({
        failure: undefined,
        types: [['shared', ['floor-2']]],
        skills: [['format', ['floor-2']]],
      });
    });

    it('leaves every-floor items and other floors’ items alone', async () => {
      // Arrange
      const types = [
        anAgentType({ id: 'builder' }),
        anAgentType({ id: 'theirs', registry: 'src-2', floors: ['floor-2'] }),
      ];
      const skills = [aSkill('everywhere'), aSkill('elsewhere', ['floor-2'])];
      const { service, agentTypes, library, skillSources } = await setup({
        types,
        skills,
        sources: [aSource('src-1'), aSource('src-2', ['floor-2'])],
      });

      // Act
      const [, failure] = await service.leaveFloor('floor-1');

      // Assert
      expect({
        failure,
        types: agentTypes.all(),
        skills: library.list().map((skill) => [skill.id, skill.floors]),
        sources: skillSources.list(),
      }).toEqual({
        failure: undefined,
        types,
        skills: [
          ['elsewhere', ['floor-2']],
          ['everywhere', undefined],
        ],
        sources: [aSource('src-1'), aSource('src-2', ['floor-2'])],
      });
    });
  });

  describe('leaving a floor, when it cannot', () => {
    it('says when it cannot read or save the types', async () => {
      // Arrange
      const reading = await setup();
      reading.agentTypes.failOn('list', storageFailure);
      const removing = await setup({ types: [anAgentType({ id: 'mine', floorId: 'floor-1' })] });
      removing.agentTypes.failOn('remove', storageFailure);

      // Act
      const failures = [
        (await reading.service.leaveFloor('floor-1'))[1],
        (await removing.service.leaveFloor('floor-1'))[1],
      ];

      // Assert
      expect(failures).toEqual([storageFailure, storageFailure]);
    });

    it('says when a type losing a skill cannot be saved', async () => {
      // Arrange
      const { service, agentTypes } = await setup({
        types: [anAgentType({ id: 'builder', skills: ['alone'] })],
        skills: [aSkill('alone', ['floor-1'])],
      });
      agentTypes.failOn('save', storageFailure);

      // Act
      const [, failure] = await service.leaveFloor('floor-1');

      // Assert
      expect(failure).toBe(storageFailure);
    });

    it('says when a source cannot be removed or kept', async () => {
      // Arrange
      const removing = await setup({ sources: [aSource('src-1', ['floor-1'])] });
      removing.sourceRecords.failOn('remove', storageFailure);
      const keeping = await setup({ sources: [aSource('src-1', ['floor-1', 'floor-2'])] });
      keeping.sourceRecords.failOn('save', storageFailure);

      // Act
      const failures = [
        (await removing.service.leaveFloor('floor-1'))[1],
        (await keeping.service.leaveFloor('floor-1'))[1],
      ];

      // Assert
      expect(failures).toEqual([storageFailure, storageFailure]);
    });

    it('tells the windows of what it removed before a step failed', async () => {
      // Arrange
      const { service, agentTypes, events } = await setup({
        types: [
          anAgentType({ id: 'mine', floorId: 'floor-1' }),
          anAgentType({ id: 'builder', skills: ['alone'] }),
        ],
        skills: [aSkill('alone', ['floor-1'])],
      });
      agentTypes.failOn('save', storageFailure);

      // Act
      const [, failure] = await service.leaveFloor('floor-1');

      // Assert
      expect({
        failure,
        changed: events.ofType('office.changed').length,
        types: agentTypes.all().map((type) => type.id),
      }).toEqual({ failure: storageFailure, changed: 1, types: ['builder'] });
    });

    it('says when a registry’s skill left on no floor cannot be removed', async () => {
      // Arrange
      const { service, library, skillRecords } = await setup();
      library.mirror('gone', [{ text: aSkill('lint').text, files: [] }], ['floor-1']);
      skillRecords.failOn('remove', storageFailure);

      // Act
      const [, failure] = await service.leaveFloor('floor-1');

      // Assert
      expect({ failure, skills: library.list() }).toEqual({ failure: storageFailure, skills: [] });
    });

    it('answers any other failure of a source as a storage failure', async () => {
      // Arrange
      const { service } = await setup({ sources: [aSource('src-1', ['floor-1', 'floor-2'])] });
      const gone = new SkillSourceNotFoundFailure('src-1');
      vi.spyOn(SkillSources.prototype, 'update').mockResolvedValueOnce(Fail(gone));

      // Act
      const [, failure] = await service.leaveFloor('floor-1');

      // Assert
      expect(failure).toEqual(new StorageFailure(gone));
    });
  });

  describe("a registry's skills and types", () => {
    it('refuses to remove or give one away, and copies a type as the floor’s own without the registry’s skills', async () => {
      // Arrange
      const { service, library } = await setup({
        types: [
          anAgentType({ id: 'reviewer', registry: 'reg-1', floors: ['floor-1'], skills: ['lint'] }),
        ],
      });
      library.mirror('reg-1', [{ text: aSkill('lint').text, files: [] }], ['floor-1']);

      // Act
      const [, removingType] = await service.removeType('reviewer', 'floor-1');
      const [, removingSkill] = await service.removeSkill('lint', 'floor-1');
      const [, copyingSkill] = await service.copySkill('lint', 'floor-2');
      const [copy] = await service.copyType('reviewer', 'floor-2');

      // Assert
      expect({
        removingType,
        removingSkill,
        copyingSkill,
        copy: { floorId: copy?.floorId, registry: copy?.registry, floors: copy?.floors },
        lint: library.get('lint')?.floors,
      }).toEqual({
        removingType: new RegistryEntryFailure('reviewer', 'reg-1'),
        removingSkill: new RegistryEntryFailure('lint', 'reg-1'),
        copyingSkill: new RegistryEntryFailure('lint', 'reg-1'),
        copy: { floorId: 'floor-2', registry: undefined, floors: undefined },
        lint: ['floor-1'],
      });
    });
  });
});
