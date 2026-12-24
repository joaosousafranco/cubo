import { Fail, type Failure, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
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
import { HiddenAgentTypeFailure } from '../../models/HiddenAgentTypeFailure';
import { RegistryEntryFailure } from '../../models/RegistryEntryFailure';
import type { Skill } from '../../models/Skill';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import type { SkillSource } from '../../models/SkillSource';
import { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../skill-library/SkillLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillSources } from '../skill-sources/SkillSources';
import { TaskRunner } from '../task-runner/TaskRunner';

/** An item on a list of floors, rather than on every floor. */
type OnFloors<T> = T & { readonly floors: readonly string[] };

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
    private readonly sources: SkillSources,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly floorLibrary: FloorLibrary,
    /** Hears of each change, so the people at work read their floor's library as it is now. */
    @Inject(forwardRef(() => TaskRunner)) private readonly runner: TaskRunner,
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
      | HiddenAgentTypeFailure
      | FloorNotFoundFailure
      | StorageFailure
    >
  > {
    const [found, failure] = await this.typeOn(agentTypeId, floorId);
    if (failure) return Fail(failure);
    const { type, floor } = found;
    if (type.hidden) return Fail(new HiddenAgentTypeFailure(agentTypeId));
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
    await this.changed();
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
    await this.changed();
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
    await this.changed();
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
    if (!type || type.temporary || type.hidden)
      return Fail(new AgentTypeNotFoundFailure(agentTypeId));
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
    await this.changed();
    return Ok(copy);
  }

  /**
   * A floor is closing: its own types go, even while its people work as them (they leave with it), and the types, skills
   * and skill sources only it had go too; the ones it shared stay on the other floors. A source that goes takes its skills
   * and types with it, as removing it does, but stays on no floor while people of another floor work as its types. Items
   * every floor has, and playbooks, stay.
   */
  async leaveFloor(floorId: string): Promise<Result<void, StorageFailure>> {
    const left = await this.leave(floorId);
    // The windows are told even when a step failed: the ones before it already removed what they did.
    await this.changed();
    return left;
  }

  private async leave(floorId: string): Promise<Result<void, StorageFailure>> {
    for (const source of this.onFloor(this.sources.list(), floorId)) {
      const [, failure] = await this.leaveSource(source, floorId);
      if (failure) return Fail(failure);
    }
    const [types, listFailure] = await this.agentTypes.list();
    if (listFailure) return Fail(listFailure);
    for (const type of types) {
      const [, failure] = await this.leaveType(type, floorId);
      if (failure) return Fail(failure);
    }
    for (const skill of this.onFloor(this.skills.list(), floorId)) {
      const [, failure] = await this.leaveSkill(skill, floorId);
      if (failure) return Fail(failure);
    }
    return Ok(undefined);
  }

  /** The items the floor's library has from a list of floors; one every floor has is not among them. */
  private onFloor<T extends { readonly floors?: readonly string[] }>(
    items: readonly T[],
    floorId: string,
  ): OnFloors<T>[] {
    return items.filter((item): item is OnFloors<T> => item.floors?.includes(floorId) === true);
  }

  private async leaveSource(
    source: OnFloors<SkillSource>,
    floorId: string,
  ): Promise<Result<void, StorageFailure>> {
    const floors = source.floors.filter((id) => id !== floorId);
    if (floors.length === 0) {
      const [, failure] = await this.sources.remove(source.id);
      if (!failure) return Ok(undefined);
      if (!isFailure(AgentTypeInUseFailure)(failure)) return Fail(this.stored(failure));
    }
    const [, failure] = await this.sources.update(source.id, { floors });
    return failure ? Fail(this.stored(failure)) : Ok(undefined);
  }

  private async leaveType(type: AgentType, floorId: string): Promise<Result<void, StorageFailure>> {
    if (type.floorId === floorId) return this.agentTypes.remove(type.id);
    if (!type.floors?.includes(floorId)) return Ok(undefined);
    const floors = type.floors.filter((id) => id !== floorId);
    return floors.length === 0
      ? this.agentTypes.remove(type.id)
      : this.agentTypes.save({ ...type, floors });
  }

  /** A registry's skill left on no floor (its source is gone) leaves the library as a sync would drop it. */
  private async leaveSkill(
    skill: OnFloors<Skill>,
    floorId: string,
  ): Promise<Result<void, StorageFailure>> {
    const floors = skill.floors.filter((id) => id !== floorId);
    if (floors.length > 0) {
      this.skills.setFloors(skill.id, floors);
      return Ok(undefined);
    }
    if (skill.registry) return this.skills.forgetSkill(skill.id);
    const [, failure] = await this.skills.remove(skill.id);
    return failure ? Fail(this.stored(failure)) : Ok(undefined);
  }

  private stored(failure: Failure): StorageFailure {
    return isFailure(StorageFailure)(failure) ? failure : new StorageFailure(failure);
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

  /** The windows are told, and the people at work whose instructions now read differently pick them up on their next turn. */
  private async changed(): Promise<void> {
    this.events.publish({ type: 'office.changed' });
    await this.runner.refreshInstructions();
  }
}
