import { aFloor, anAgentType, aStaffMember } from '../../../../test/builders';
import { InMemoryRepository } from '../../../../test/InMemoryRepository';
import { TestModels } from '../../../../test/TestModels';
import { FixedClock, RecordingEvents, SequentialIds, TEST_NOW } from '../../../../test/TestSystem';
import type { AgentType } from '../../models/AgentType';
import { AgentTypeInUseFailure } from '../../models/AgentTypeInUseFailure';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import type { Floor } from '../../models/Floor';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { RegistryEntryFailure } from '../../models/RegistryEntryFailure';
import type { Skill } from '../../models/Skill';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import type { StaffMember } from '../../models/StaffMember';
import { StorageFailure } from '../../models/StorageFailure';
import { SkillLibrary } from '../skill-library/SkillLibrary';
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

async function setup({
  types = [anAgentType()],
  staff = [] as StaffMember[],
  skills = [] as Skill[],
  floors = [aFloor(), aFloor({ id: 'floor-2', name: 'billing', path: '/work/billing' })],
} = {}) {
  const floorRepository = new InMemoryRepository<Floor>(floors);
  const agentTypes = new InMemoryRepository<AgentType>(types);
  const staffRepository = new InMemoryRepository<StaffMember>(staff);
  const events = new RecordingEvents();
  const library = new SkillLibrary(
    new InMemoryRepository<Skill>(skills),
    agentTypes,
    events,
    new FixedClock(),
    models.skillFiles,
    models.fingerprint,
  );
  await library.load();
  const service = new FloorLibraryService(
    floorRepository,
    agentTypes,
    staffRepository,
    library,
    events,
    new SequentialIds(),
    models.floorLibrary,
  );
  return { service, floors: floorRepository, agentTypes, staff: staffRepository, library, events };
}

const storageFailure = new StorageFailure('disk full');

describe('FloorLibraryService', () => {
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
