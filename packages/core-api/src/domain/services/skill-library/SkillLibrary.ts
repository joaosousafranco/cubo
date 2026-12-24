import type { LibraryProposal } from '@cubo/contract/kernel/LibraryProposals';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
import type { SkillSeedsRepository } from '../../../repositories/skill-seeds-repository/SkillSeedsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillsRepository } from '../../../repositories/skills-repository/SkillsRepository';
import type { AgentType } from '../../models/AgentType';
import type { BuiltInSkill } from '../../models/BuiltInSkills';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Fingerprint } from '../../models/Fingerprint';
import { InvalidSkillFailure } from '../../models/InvalidSkillFailure';
import { RegistryEntryFailure } from '../../models/RegistryEntryFailure';
import type { ProposedSkill, Skill, SkillFile } from '../../models/Skill';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillFiles } from '../../models/SkillFiles';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock } from '../../ports/System';
import { TaskRunner } from '../task-runner/TaskRunner';

/** What a registry's sync did to the library: the skills it keeps, those whose name was taken, and those it could not read. */
export type RegistrySkills = {
  readonly kept: readonly string[];
  readonly taken: readonly string[];
  readonly unreadable: number;
};

/** The library's skills, and the agent types that use each. */
@Injectable()
export class SkillLibrary {
  private readonly skills = new Map<string, Skill>();

  constructor(
    private readonly repository: SkillsRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly skillFiles: SkillFiles,
    private readonly fingerprint: Fingerprint,
    /** Hears of each change, so the people at work read their skills as they are now. */
    @Inject(forwardRef(() => TaskRunner)) private readonly runner: TaskRunner,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [skills, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const skill of skills) this.skills.set(skill.id, skill);
    return Ok(undefined);
  }

  /**
   * Seeds each built-in skill once, giving it to the built-in types that use it. A seeded skill is written down, so one
   * the user removes stays removed and an edit stays theirs; a built-in added in a later version is seeded then.
   */
  async seed(
    builtIns: readonly BuiltInSkill[],
    seeds: SkillSeedsRepository,
  ): Promise<Result<void, StorageFailure>> {
    const [seeded, seedsFailure] = await seeds.list();
    if (seedsFailure) return Fail(seedsFailure);
    const done = new Set(seeded.map((seed) => seed.id));
    const [listed, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);
    const types = new Map(listed.map((type) => [type.id, type]));
    const now = this.clock.now();
    for (const builtIn of builtIns.filter((one) => !done.has(one.id))) {
      if (!this.skills.has(builtIn.id)) {
        const [skill] = this.skillFiles.skillFrom(builtIn.text, now);
        if (skill) {
          const [, failure] = await this.repository.save({ ...skill, builtIn: true });
          if (failure) return Fail(failure);
          this.skills.set(skill.id, { ...skill, builtIn: true });
          const [, typeFailure] = await this.giveToTypes(types, builtIn);
          if (typeFailure) return Fail(typeFailure);
        }
      }
      const [, failure] = await seeds.save({ id: builtIn.id });
      if (failure) return Fail(failure);
    }
    return this.upgrade(builtIns, now);
  }

  /** Brings each built-in still as an earlier office shipped it up to date; one the user changed stays theirs. */
  private async upgrade(
    builtIns: readonly BuiltInSkill[],
    now: string,
  ): Promise<Result<void, StorageFailure>> {
    for (const builtIn of builtIns) {
      const stored = this.skills.get(builtIn.id);
      if (!stored?.builtIn || !builtIn.earlier?.includes(this.fingerprint.fingerprint(stored.text)))
        continue;
      const [skill] = this.skillFiles.skillFrom(builtIn.text, now);
      if (!skill) continue;
      const upgraded: Skill = {
        ...stored,
        description: skill.description,
        userInvocable: skill.userInvocable,
        text: skill.text,
        updatedAt: now,
      };
      const [, failure] = await this.repository.save(upgraded);
      if (failure) return Fail(failure);
      this.skills.set(upgraded.id, upgraded);
    }
    return Ok(undefined);
  }

  /** The skills, by id; a skill a task proposed is not one of them until you keep it. */
  list(): readonly Skill[] {
    return [...this.skills.values()]
      .filter((skill) => !skill.proposal)
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /** The skills tasks proposed and you have not kept, oldest first. */
  proposals(): readonly ProposedSkill[] {
    return [...this.skills.values()]
      .filter((skill): skill is ProposedSkill => skill.proposal !== undefined)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  get(skillId: string): Skill | undefined {
    return this.skills.get(skillId);
  }

  /** A skill's own text: the snapshot leaves it out, the console asks for it when a skill is opened. */
  text(skillId: string): Result<string, SkillNotFoundFailure> {
    const skill = this.skills.get(skillId);
    return skill ? Ok(skill.text) : Fail(new SkillNotFoundFailure(skillId));
  }

  /** One of the files a skill's folder keeps, by its path in the folder. */
  file(skillId: string, path: string): Result<string, SkillNotFoundFailure> {
    const file = this.skills.get(skillId)?.files?.find((one) => one.path === path);
    return file ? Ok(file.text) : Fail(new SkillNotFoundFailure(`${skillId}/${path}`));
  }

  /** The skills an agent type uses that the library has, in the type's order. */
  forType(agentType: Pick<AgentType, 'skills'>): readonly Skill[] {
    return (agentType.skills ?? []).flatMap((id) => this.skills.get(id) ?? []);
  }

  /**
   * A new skill from its SKILL.md and the other files of its folder; its `name` is its id, which must be free. Added on a
   * floor, only that floor has it. Given who proposed it, it is a proposal: in no list until you keep it.
   */
  add(
    text: string,
    floorId?: string,
    files: readonly SkillFile[] = [],
    proposal?: LibraryProposal,
  ): Result<Skill, InvalidSkillFailure> {
    const [made, invalid] = this.skillFiles.skillFrom(text, this.clock.now(), {
      ...(floorId ? { floors: [floorId] } : {}),
      files: this.skillFiles.skillFilesFrom(files),
    });
    if (invalid) return Fail(invalid);
    if (this.skills.has(made.id)) {
      return Fail(new InvalidSkillFailure(`The library already has a skill called ${made.id}.`));
    }
    const skill = proposal ? { ...made, proposal } : made;
    this.keep(skill);
    return Ok(skill);
  }

  /** A proposed skill joins the library. */
  keepProposal(skillId: string): Result<Skill, SkillNotFoundFailure> {
    const existing = this.skills.get(skillId);
    if (!existing) return Fail(new SkillNotFoundFailure(skillId));
    const { proposal: _proposal, ...rest } = existing;
    const skill = { ...rest, updatedAt: this.clock.now() };
    this.keep(skill);
    return Ok(skill);
  }

  /** The floors whose library has the skill. */
  setFloors(skillId: string, floors: readonly string[]): Result<Skill, SkillNotFoundFailure> {
    const existing = this.skills.get(skillId);
    if (!existing) return Fail(new SkillNotFoundFailure(skillId));
    const skill = { ...existing, floors };
    this.keep(skill);
    return Ok(skill);
  }

  /** A skill's new SKILL.md. Its name stays: a built-in the user edits becomes theirs; a registry's is read-only. */
  update(
    skillId: string,
    text: string,
  ): Result<Skill, SkillNotFoundFailure | InvalidSkillFailure | RegistryEntryFailure> {
    const existing = this.skills.get(skillId);
    if (!existing) return Fail(new SkillNotFoundFailure(skillId));
    if (existing.registry) return Fail(new RegistryEntryFailure(skillId, existing.registry));
    const [skill, invalid] = this.skillFiles.skillFrom(text, this.clock.now(), existing);
    if (invalid) return Fail(invalid);
    if (skill.id !== skillId) {
      return Fail(
        new InvalidSkillFailure(
          `Keep the skill's name ${skillId}; add a new skill for another name.`,
        ),
      );
    }
    this.keep(skill);
    return Ok(skill);
  }

  /** Removes a skill; the agent types that used it lose it. A registry's stays until a sync drops it. */
  async remove(
    skillId: string,
  ): Promise<Result<void, SkillNotFoundFailure | RegistryEntryFailure | StorageFailure>> {
    const existing = this.skills.get(skillId);
    if (!existing) return Fail(new SkillNotFoundFailure(skillId));
    if (existing.registry) return Fail(new RegistryEntryFailure(skillId, existing.registry));
    const [types, failure] = await this.agentTypes.list();
    if (failure) return Fail(failure);
    for (const type of types.filter((one) => one.skills?.includes(skillId))) {
      const [, saveFailure] = await this.agentTypes.save({
        ...type,
        skills: type.skills!.filter((id) => id !== skillId),
      });
      if (saveFailure) return Fail(saveFailure);
    }
    // The skill leaves the library only once its record is gone, so it does not come back on the next start.
    const [, removeFailure] = await this.repository.remove(skillId);
    if (!removeFailure) this.skills.delete(skillId);
    // The types lost the skill either way, so the windows are told even when its record stays.
    this.changed();
    return removeFailure ? Fail(removeFailure) : Ok(undefined);
  }

  /**
   * Puts a registry's skills in the library as a sync read them, on the registry's floors: new ones, changed ones, and
   * none it no longer keeps. A name the library has from elsewhere stays theirs: the first by name wins.
   */
  mirror(
    registry: string,
    entries: readonly { readonly text: string; readonly files: readonly SkillFile[] }[],
    floors?: readonly string[],
  ): RegistrySkills {
    const now = this.clock.now();
    const kept: string[] = [];
    const taken: string[] = [];
    let unreadable = 0;
    for (const entry of entries) {
      const [skill, invalid] = this.skillFiles.skillFrom(entry.text, now, {
        files: this.skillFiles.skillFilesFrom(entry.files),
      });
      if (invalid) {
        unreadable += 1;
        continue;
      }
      const current = this.skills.get(skill.id);
      if (kept.includes(skill.id) || (current && current.registry !== registry)) {
        taken.push(skill.id);
        continue;
      }
      const { floors: _floors, ...rest } = skill;
      this.keep({
        ...rest,
        createdAt: current?.createdAt ?? now,
        registry,
        ...(floors ? { floors } : {}),
      });
      kept.push(skill.id);
    }
    for (const gone of this.list().filter(
      (one) => one.registry === registry && !kept.includes(one.id),
    )) {
      // A sync is not failed by a file it cannot update: the skill is gone from the library either way.
      void this.forgetSkill(gone.id);
    }
    return { kept, taken, unreadable };
  }

  /** A registry's skills move to the floors it is on now. */
  refloor(registry: string, floors?: readonly string[]): void {
    for (const { floors: _floors, ...skill } of this.list().filter(
      (one) => one.registry === registry,
    )) {
      this.keep({ ...skill, ...(floors ? { floors } : {}) });
    }
  }

  /** A registry's skills leave the library with it. */
  forget(registry: string): void {
    for (const skill of this.list().filter((one) => one.registry === registry))
      void this.forgetSkill(skill.id);
  }

  /**
   * One registry skill leaves the library, as a sync that no longer finds it drops it; resolves once its record is
   * removed. It leaves memory before its record is gone, unlike `remove`: a registry's skill that stays on disk comes
   * back on the next sync anyway.
   */
  forgetSkill(skillId: string): Promise<Result<void, StorageFailure>> {
    this.skills.delete(skillId);
    const removing = this.repository.remove(skillId);
    this.changed();
    return removing;
  }

  /** Gives a built-in to the types that use it, keeping `types` current as each is saved. */
  private async giveToTypes(
    types: Map<string, AgentType>,
    builtIn: BuiltInSkill,
  ): Promise<Result<void, StorageFailure>> {
    for (const type of builtIn.types.flatMap((id) => types.get(id) ?? [])) {
      const skills = type.skills ?? [];
      if (skills.includes(builtIn.id)) continue;
      const given = { ...type, skills: [...skills, builtIn.id] };
      const [, failure] = await this.agentTypes.save(given);
      if (failure) return Fail(failure);
      types.set(type.id, given);
    }
    return Ok(undefined);
  }

  private keep(skill: Skill): void {
    this.skills.set(skill.id, skill);
    void this.repository.save(skill);
    this.changed();
  }

  /**
   * The windows are told, and the people at work whose instructions now read differently pick them up on their next turn
   * (the library is read as it is in memory, so they see this change already).
   */
  private changed(): void {
    this.events.publish({ type: 'office.changed' });
    void this.runner.refreshInstructions();
  }
}
