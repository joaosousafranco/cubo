import type { LibraryProposal } from '@cubo/contract/kernel/LibraryProposals';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessesRepository } from '../../../repositories/harnesses-repository/HarnessesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentManifest } from '../../models/AgentManifest';
import type { AgentType, AgentTypeInput } from '../../models/AgentType';
import { AgentTypeInUseFailure } from '../../models/AgentTypeInUseFailure';
import { AgentTypeNotFoundFailure } from '../../models/AgentTypeNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypeRules } from '../../models/AgentTypeRules';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
import { HiddenAgentTypeFailure } from '../../models/HiddenAgentTypeFailure';
import type { InvalidAgentTypeFailure } from '../../models/InvalidAgentTypeFailure';
import { RegistryEntryFailure } from '../../models/RegistryEntryFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TypeIdentityReading } from '../../models/TypeIdentityReading';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypeNamer } from '../agent-type-namer/AgentTypeNamer';
import { TaskRunner } from '../task-runner/TaskRunner';

type SaveFailure = InvalidAgentTypeFailure | HarnessNotFoundFailure | StorageFailure;
type ChangeFailure =
  SaveFailure | AgentTypeNotFoundFailure | RegistryEntryFailure | HiddenAgentTypeFailure;

/** What a registry's sync did to the agent types: those it keeps, those whose title was taken, those it could not read. */
export type RegistryTypes = {
  readonly kept: readonly string[];
  readonly taken: readonly string[];
  readonly unreadable: number;
};

@Injectable()
export class AgentTypesService {
  constructor(
    private readonly agentTypes: AgentTypesRepository,
    private readonly harnesses: HarnessesRepository,
    private readonly staff: StaffRepository,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly namer: AgentTypeNamer,
    private readonly agentTypeRules: AgentTypeRules,
    private readonly agentManifest: AgentManifest,
    private readonly typeIdentityReading: TypeIdentityReading,
    /** Hears of each change, so the people at work read their type as it is now. */
    @Inject(forwardRef(() => TaskRunner)) private readonly runner: TaskRunner,
  ) {}

  list(): Promise<Result<readonly AgentType[], StorageFailure>> {
    return this.agentTypes.list();
  }

  /**
   * A new type, in one floor's library when a floor is named, else in every floor's. Given only its instructions, the
   * office's model names it. Given who proposed it, it is a proposal: in no list until you keep it.
   */
  async create(
    input: AgentTypeInput,
    floorId?: string,
    proposal?: LibraryProposal,
  ): Promise<Result<AgentType, SaveFailure>> {
    const [agentType, failure] = this.agentTypeRules.createAgentType(
      this.ids.newId('type'),
      await this.namer.name(input),
      floorId,
    );
    if (failure) return Fail(failure);
    return this.store(proposal ? { ...agentType, proposal } : agentType);
  }

  /** A type's new settings; a registry's is read-only. */
  async update(
    agentTypeId: string,
    input: AgentTypeInput,
  ): Promise<Result<AgentType, ChangeFailure>> {
    const [current, getFailure] = await this.changeable(agentTypeId);
    if (getFailure) return Fail(getFailure);
    const [agentType, failure] = this.agentTypeRules.updateAgentType(
      current,
      await this.namer.name(input),
    );
    if (failure) return Fail(failure);
    return this.store(agentType);
  }

  /**
   * Saves a type written as an AGENT.md: a new one, or the named type changed. A manifest that does not read leaves the
   * type as it was, and says why.
   */
  async saveManifest(
    text: string,
    agentTypeId?: string,
    floorId?: string,
  ): Promise<Result<AgentType, ChangeFailure>> {
    const [input, failure] = this.agentManifest.parseAgentManifest(text);
    if (failure) return Fail(failure);
    return agentTypeId ? this.update(agentTypeId, input) : this.create(input, floorId);
  }

  /**
   * Gives every agent of the type a model: new hires get it, and so do the type's people who still run the model the type
   * gave them. Someone given a model of their own keeps it.
   */
  async setModel(agentTypeId: string, model: string): Promise<Result<void, ChangeFailure>> {
    const [current, getFailure] = await this.changeable(agentTypeId);
    if (getFailure) return Fail(getFailure);
    const [everyone, listFailure] = await this.staff.list();
    if (listFailure) return Fail(listFailure);
    const [, failure] = await this.store({ ...current, model });
    if (failure) return Fail(failure);
    const following = everyone.filter(
      (m) => m.agentTypeId === agentTypeId && m.modelId === current.model,
    );
    for (const member of following) {
      const [, saveFailure] = await this.staff.save({ ...member, modelId: model });
      if (saveFailure) return Fail(saveFailure);
    }
    return Ok(undefined);
  }

  async remove(
    agentTypeId: string,
  ): Promise<
    Result<
      void,
      | AgentTypeNotFoundFailure
      | AgentTypeInUseFailure
      | RegistryEntryFailure
      | HiddenAgentTypeFailure
      | StorageFailure
    >
  > {
    const [, getFailure] = await this.changeable(agentTypeId);
    if (getFailure) return Fail(getFailure);
    const [everyone, listFailure] = await this.staff.list();
    if (listFailure) return Fail(listFailure);
    const staffCount = everyone.filter((m) => m.agentTypeId === agentTypeId).length;
    if (staffCount > 0) return Fail(new AgentTypeInUseFailure(agentTypeId, staffCount));
    const [, failure] = await this.agentTypes.remove(agentTypeId);
    if (failure) return Fail(failure);
    await this.changed();
    return Ok(undefined);
  }

  /**
   * Puts a registry's agent types in the office as a sync read their AGENT.md files, on the registry's floors: a type
   * keeps its id from sync to sync. A title another type has stays theirs (the first by name wins), a type whose harness
   * the office lacks is left out, and one the registry no longer keeps goes unless someone works as it. One with no title
   * takes it from its instructions, and one with no harness runs on any.
   */
  async mirror(
    registry: string,
    manifests: readonly string[],
    floors?: readonly string[],
  ): Promise<Result<RegistryTypes, StorageFailure>> {
    const [types, listFailure] = await this.agentTypes.list();
    if (listFailure) return Fail(listFailure);
    const [harnesses, harnessesFailure] = await this.harnesses.list();
    if (harnessesFailure) return Fail(harnessesFailure);
    const titleOf = (type: Pick<AgentType, 'title'>) => type.title.toLowerCase();
    const others = new Set(types.filter((type) => type.registry !== registry).map(titleOf));
    const own = new Map(
      types.filter((type) => type.registry === registry).map((type) => [titleOf(type), type]),
    );
    const kept: AgentType[] = [];
    const taken: string[] = [];
    let unreadable = 0;
    for (const manifest of manifests) {
      const [read, invalid] = this.agentManifest.parseAgentManifest(manifest);
      if (
        invalid ||
        (read.harnessId && !harnesses.some((harness) => harness.id === read.harnessId))
      ) {
        unreadable += 1;
        continue;
      }
      const input = {
        ...read,
        title: read.title.trim() || this.typeIdentityReading.fallbackTitle(read.instructions),
      };
      const title = titleOf(input);
      if (others.has(title) || kept.some((type) => titleOf(type) === title)) {
        taken.push(input.title);
        continue;
      }
      const [type, failure] = this.agentTypeRules.createAgentType(
        own.get(title)?.id ?? this.ids.newId('type'),
        input,
      );
      if (failure) {
        unreadable += 1;
        continue;
      }
      const mirrored: AgentType = { ...type, registry, ...(floors ? { floors } : {}) };
      const [, saveFailure] = await this.agentTypes.save(mirrored);
      if (saveFailure) return Fail(saveFailure);
      kept.push(mirrored);
    }
    const [, dropFailure] = await this.dropped(
      [...own.values()].filter((type) => !kept.some((one) => one.id === type.id)),
    );
    if (dropFailure) return Fail(dropFailure);
    await this.changed();
    return Ok({ kept: kept.map((type) => type.title), taken, unreadable });
  }

  /** A registry's types move to the floors it is on now. */
  async refloor(
    registry: string,
    floors?: readonly string[],
  ): Promise<Result<void, StorageFailure>> {
    const [types, listFailure] = await this.agentTypes.list();
    if (listFailure) return Fail(listFailure);
    for (const { floors: _floors, ...type } of types.filter((one) => one.registry === registry)) {
      const [, failure] = await this.agentTypes.save({ ...type, ...(floors ? { floors } : {}) });
      if (failure) return Fail(failure);
    }
    await this.changed();
    return Ok(undefined);
  }

  /** A registry's types leave with it; refused while someone works as one of them. */
  async forget(registry: string): Promise<Result<void, AgentTypeInUseFailure | StorageFailure>> {
    const [types, listFailure] = await this.agentTypes.list();
    if (listFailure) return Fail(listFailure);
    const theirs = types.filter((type) => type.registry === registry);
    const [everyone, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    const busy = theirs.find((type) => everyone.some((member) => member.agentTypeId === type.id));
    if (busy) {
      return Fail(
        new AgentTypeInUseFailure(
          busy.id,
          everyone.filter((member) => member.agentTypeId === busy.id).length,
        ),
      );
    }
    const [, failure] = await this.dropped(theirs);
    if (failure) return Fail(failure);
    await this.changed();
    return Ok(undefined);
  }

  /** Removes the types nobody works as; one somebody does stays. */
  private async dropped(types: readonly AgentType[]): Promise<Result<void, StorageFailure>> {
    const [everyone, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    for (const type of types.filter(
      (one) => !everyone.some((member) => member.agentTypeId === one.id),
    )) {
      const [, failure] = await this.agentTypes.remove(type.id);
      if (failure) return Fail(failure);
    }
    return Ok(undefined);
  }

  /** A type the user may change: one the office has that no registry brings and the office does not keep hidden. */
  private async changeable(
    agentTypeId: string,
  ): Promise<
    Result<
      AgentType,
      AgentTypeNotFoundFailure | RegistryEntryFailure | HiddenAgentTypeFailure | StorageFailure
    >
  > {
    const [current, getFailure] = await this.agentTypes.get(agentTypeId);
    if (getFailure) return Fail(getFailure);
    if (!current) return Fail(new AgentTypeNotFoundFailure(agentTypeId));
    if (current.hidden) return Fail(new HiddenAgentTypeFailure(agentTypeId));
    return current.registry
      ? Fail(new RegistryEntryFailure(agentTypeId, current.registry))
      : Ok(current);
  }

  /** Saves a type; one that picks a harness needs the office to have it. */
  private async store(agentType: AgentType): Promise<Result<AgentType, SaveFailure>> {
    if (agentType.harnessId) {
      const [harness, harnessFailure] = await this.harnesses.get(agentType.harnessId);
      if (harnessFailure) return Fail(harnessFailure);
      if (!harness) return Fail(new HarnessNotFoundFailure(agentType.harnessId));
    }
    const [, failure] = await this.agentTypes.save(agentType);
    if (failure) return Fail(failure);
    await this.changed();
    return Ok(agentType);
  }

  /** The windows are told, and the people at work whose instructions now read differently pick them up on their next turn. */
  private async changed(): Promise<void> {
    this.events.publish({ type: 'office.changed' });
    await this.runner.refreshInstructions();
  }
}
