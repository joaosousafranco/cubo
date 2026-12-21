import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { AgentType } from '../../models/AgentType';
import { InvalidSkillFailure } from '../../models/InvalidSkillFailure';
import type { Skill } from '../../models/Skill';
import { SkillNotFoundFailure } from '../../models/SkillNotFoundFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { MAX_TASK_SKILLS, TemporaryAgentType } from '../../models/TemporaryAgentType';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SkillLibrary } from '../skill-library/SkillLibrary';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffReservations } from '../staff-reservations/StaffReservations';
import { StaffService } from '../staff-service/StaffService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

/**
 * Skills only: a task the user gives a few skills instead of an agent type gets a type written for it, and one person
 * hired as it. Both leave once the task closes; a sweep at start takes away what an office that stopped left behind.
 * A type stays while it is on its way to its task: held from the moment it is written until the caller releases it, once
 * the task is created (or will never be), and while a person of it is reserved for a task.
 */
@Injectable()
export class TemporaryStaff {
  /** Types written for a task still being created. */
  private readonly held = new Set<string>();

  constructor(
    private readonly agentTypes: AgentTypesRepository,
    private readonly staff: StaffRepository,
    private readonly tasks: TaskJournal,
    @Inject(forwardRef(() => StaffService)) private readonly staffService: StaffService,
    private readonly library: SkillLibrary,
    private readonly settings: SettingsService,
    private readonly ids: IdGenerator,
    private readonly events: OfficeEvents,
    private readonly temporaryAgentType: TemporaryAgentType,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly reservations: StaffReservations,
  ) {}

  /**
   * Writes the type for a task that uses only these skills, on the office's harness. It is held, so no sweep takes it away,
   * until the caller calls `release` once the task is created or will never be.
   */
  async typeFor(
    skillIds: readonly string[],
  ): Promise<Result<AgentType, InvalidSkillFailure | SkillNotFoundFailure | StorageFailure>> {
    const unique = [...new Set(skillIds)];
    if (unique.length === 0 || unique.length > MAX_TASK_SKILLS) {
      return Fail(new InvalidSkillFailure(`Pick 1 to ${MAX_TASK_SKILLS} skills for the task.`));
    }
    const skills: Skill[] = [];
    for (const id of unique) {
      const skill = this.library.get(id);
      if (!skill) return Fail(new SkillNotFoundFailure(id));
      skills.push(skill);
    }
    const { officeHarnessId, defaultRunMode } = this.settings.current();
    const type = this.temporaryAgentType.temporaryAgentType({
      id: this.ids.newId('tmp'),
      skills,
      harnessId: officeHarnessId,
      defaultRunMode,
    });
    // Held before it is stored, so no sweep finds it there without its task.
    this.held.add(type.id);
    const [, failure] = await this.agentTypes.save(type);
    if (failure) {
      this.release(type.id);
      return Fail(failure);
    }
    this.events.publish({ type: 'office.changed' });
    return Ok(type);
  }

  /** Lets go of a type `typeFor` wrote, once its task is created or will never be. */
  release(typeId: string): void {
    this.held.delete(typeId);
  }

  /** Takes away each one-task type no open task uses any more, and the people hired as it. */
  async sweep(): Promise<Result<void, StorageFailure>> {
    const [types, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);
    const inUse = new Set(
      this.tasks
        .all()
        .filter((task) => this.taskLifecycle.isOpen(task))
        .map((task) => task.agentTypeId),
    );
    const unused = types.filter(
      (type) => type.temporary && !inUse.has(type.id) && !this.held.has(type.id),
    );
    if (unused.length === 0) return Ok(undefined);
    const [people, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    // A type whose person is reserved for a task on its way to the journal stays, and so do they.
    const done = unused.filter(
      (type) =>
        !people.some((one) => one.agentTypeId === type.id && this.reservations.isReserved(one.id)),
    );
    for (const type of done) {
      for (const person of people.filter((one) => one.agentTypeId === type.id))
        await this.staffService.fire(person.id);
      const [, failure] = await this.agentTypes.remove(type.id);
      if (failure) return Fail(failure);
    }
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }
}
