import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { AgentType } from '../../models/AgentType';
import { AgentTypeInUseFailure } from '../../models/AgentTypeInUseFailure';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
import type { Floor } from '../../models/Floor';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorLibrary } from '../../models/FloorLibrary';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { RegistryEntryFailure } from '../../models/RegistryEntryFailure';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../skill-library/SkillLibrary';

/**
 * Each floor's library: the office-wide agent types and skills (the built-ins among them) it did not remove, and its
 * own. Removing an office-wide one removes it from that floor only; removing a floor's own deletes it.
 */
@Injectable()
export class FloorLibraryService {
  constructor(
    private readonly floors: FloorsRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly staff: StaffRepository,
    private readonly skills: SkillLibrary,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly floorLibrary: FloorLibrary,
  ) {}

  /**
   * Takes a type out of the floor's library; refused while someone on the floor works as it, and for a registry's (turn
   * the registry off on the floor instead).
   */
  async removeType(
    agentTypeId: string,
    floorId: string,
  ): Promise<
    Result<
      void,
      | AgentTypeNotFoundFailure
      | AgentTypeInUseFailure
      | RegistryEntryFailure
      | FloorNotFoundFailure
      | StorageFailure
    >
  > {
    const [found, failure] = await this.typeOn(agentTypeId, floorId);
    if (failure) return Fail(failure);
    const { type, floor } = found;
    if (type.registry) return Fail(new RegistryEntryFailure(agentTypeId, type.registry));
    const [everyone, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    const working = everyone.filter(
      (m) => m.agentTypeId === agentTypeId && m.floorId === floorId,
    ).length;
    if (working > 0) return Fail(new AgentTypeInUseFailure(agentTypeId, working));
    const [, removeFailure] =
      type.floorId === floorId
        ? await this.agentTypes.remove(agentTypeId)
        : await this.floors.save({
            ...floor,
            hiddenTypes: this.floorLibrary.withId(floor.hiddenTypes, agentTypeId),
          });
    if (removeFailure) return Fail(removeFailure);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /**
   * Takes a skill out of the floor's library; the floor's own types lose it. One no other floor has is deleted; a
   * registry's is refused (turn the registry off on the floor instead).
   */
  async removeSkill(
    skillId: string,
    floorId: string,
  ): Promise<
    Result<
      void,
      SkillNotFoundFailure | RegistryEntryFailure | FloorNotFoundFailure | StorageFailure
    >
  > {
    const [floor, floorFailure] = await this.floor(floorId);
    if (floorFailure) return Fail(floorFailure);
    const skill = this.skills.get(skillId);
    if (!skill || !this.floorLibrary.skillOnFloor(skill, floor))
      return Fail(new SkillNotFoundFailure(skillId));
    if (skill.registry) return Fail(new RegistryEntryFailure(skillId, skill.registry));
    const others = skill.floors?.filter((id) => id !== floorId);
    if (others?.length === 0) return this.skills.remove(skillId);
    const [, failure] = await this.takeFromOwnTypes(skillId, floorId);
    if (failure) return Fail(failure);
    if (others) {
      this.skills.setFloors(skillId, others);
      return Ok(undefined);
    }
    const [, saveFailure] = await this.floors.save({
      ...floor,
      hiddenSkills: this.floorLibrary.withId(floor.hiddenSkills, skillId),
    });
    if (saveFailure) return Fail(saveFailure);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /**
   * Gives a skill to another floor's library: the same skill, so an edit reaches every floor that has it. A registry's
   * goes where its registry is on.
   */
  async copySkill(
    skillId: string,
    floorId: string,
  ): Promise<
    Result<
      void,
      SkillNotFoundFailure | RegistryEntryFailure | FloorNotFoundFailure | StorageFailure
    >
  > {
    const [floor, floorFailure] = await this.floor(floorId);
    if (floorFailure) return Fail(floorFailure);
    const skill = this.skills.get(skillId);
    if (!skill) return Fail(new SkillNotFoundFailure(skillId));
    if (skill.registry) return Fail(new RegistryEntryFailure(skillId, skill.registry));
    if (this.floorLibrary.skillOnFloor(skill, floor)) return Ok(undefined);
    if (skill.floors) {
      this.skills.setFloors(skillId, this.floorLibrary.withId(skill.floors, floorId));
      return Ok(undefined);
    }
    const hiddenSkills = floor.hiddenSkills!.filter((id) => id !== skillId);
    const [, saveFailure] = await this.floors.save({ ...floor, hiddenSkills });
    if (saveFailure) return Fail(saveFailure);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /**
   * A copy of a type in another floor's library, with the skills it uses that the floor lacks (a registry's stay where its
   * registry is on). A registry type's copy is the floor's own to change.
   */
  async copyType(
    agentTypeId: string,
    floorId: string,
  ): Promise<Result<AgentType, AgentTypeNotFoundFailure | FloorNotFoundFailure | StorageFailure>> {
    const [type, typeFailure] = await this.agentTypes.get(agentTypeId);
    if (typeFailure) return Fail(typeFailure);
    if (!type || type.temporary) return Fail(new AgentTypeNotFoundFailure(agentTypeId));
    const [floor, floorFailure] = await this.floor(floorId);
    if (floorFailure) return Fail(floorFailure);
    const missing = (type.skills ?? []).flatMap((id) => {
      const skill = this.skills.get(id);
      return skill && !skill.registry && !this.floorLibrary.skillOnFloor(skill, floor)
        ? [skill]
        : [];
    });
    for (const skill of missing.filter((one) => one.floors)) {
      this.skills.setFloors(skill.id, this.floorLibrary.withId(skill.floors, floorId));
    }
    const unhidden = new Set(missing.filter((one) => !one.floors).map((one) => one.id));
    if (unhidden.size > 0) {
      const hiddenSkills = floor.hiddenSkills!.filter((id) => !unhidden.has(id));
      const [, saveFailure] = await this.floors.save({ ...floor, hiddenSkills });
      if (saveFailure) return Fail(saveFailure);
    }
    const {
      builtIn: _builtIn,
      floorId: _from,
      registry: _registry,
      floors: _floors,
      ...rest
    } = type;
    const copy: AgentType = { ...rest, id: this.ids.newId('copy'), builtIn: false, floorId };
    const [, failure] = await this.agentTypes.save(copy);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(copy);
  }

  private async floor(
    floorId: string,
  ): Promise<Result<Floor, FloorNotFoundFailure | StorageFailure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    return floor ? Ok(floor) : Fail(new FloorNotFoundFailure(floorId));
  }

  private async typeOn(
    agentTypeId: string,
    floorId: string,
  ): Promise<
    Result<
      { type: AgentType; floor: Floor },
      AgentTypeNotFoundFailure | FloorNotFoundFailure | StorageFailure
    >
  > {
    const [floor, floorFailure] = await this.floor(floorId);
    if (floorFailure) return Fail(floorFailure);
    const [type, failure] = await this.agentTypes.get(agentTypeId);
    if (failure) return Fail(failure);
    return type && this.floorLibrary.typeOnFloor(type, floor)
      ? Ok({ type, floor })
      : Fail(new AgentTypeNotFoundFailure(agentTypeId));
  }

  private async takeFromOwnTypes(
    skillId: string,
    floorId: string,
  ): Promise<Result<void, StorageFailure>> {
    const [types, failure] = await this.agentTypes.list();
    if (failure) return Fail(failure);
    for (const type of types.filter(
      (one) => one.floorId === floorId && one.skills?.includes(skillId),
    )) {
      const [, saveFailure] = await this.agentTypes.save({
        ...type,
        skills: type.skills!.filter((id) => id !== skillId),
      });
      if (saveFailure) return Fail(saveFailure);
    }
    return Ok(undefined);
  }
}
