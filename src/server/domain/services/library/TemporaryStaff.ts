import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { AgentType } from '../../models/agent-type/AgentType';
import { MAX_TASK_SKILLS, temporaryAgentType } from '../../models/agent-type/TemporaryAgentType';
import { InvalidSkillFailure } from '../../models/library/failures/InvalidSkillFailure';
import { SkillNotFoundFailure } from '../../models/library/failures/SkillNotFoundFailure';
import type { Skill } from '../../models/library/Skill';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { StaffMember } from '../../models/staff/StaffMember';
import { isOpen, type Task } from '../../models/task/Task';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { IdGenerator } from '../../ports/System';
import type { StaffService } from '../staff/StaffService';
import type { SettingsProvider } from '../tasks/TaskRunner';

/**
 * Skills only: a task the user gives a few skills instead of an agent type gets a type written for it, and one person
 * hired as it. Both leave once the task closes; a sweep at start takes away what an office that stopped left behind.
 */
export class TemporaryStaff {
  constructor(
    private readonly agentTypes: Repository<AgentType>,
    private readonly staff: Repository<StaffMember>,
    private readonly tasks: { all(): readonly Task[] },
    private readonly staffService: Pick<StaffService, 'fire'>,
    private readonly library: { get(skillId: string): Skill | undefined },
    private readonly settings: SettingsProvider,
    private readonly ids: IdGenerator,
    private readonly events: OfficeEvents,
  ) {}

  /** Writes the type for a task that uses only these skills, on the office's harness. */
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
    const type = temporaryAgentType({ id: this.ids.newId(), skills, harnessId: officeHarnessId, defaultRunMode });
    const [, failure] = await this.agentTypes.save(type);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(type);
  }

  /** Takes away each one-task type no open task uses any more, and the people hired as it. */
  async sweep(): Promise<Result<void, StorageFailure>> {
    const [types, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);
    const inUse = new Set(
      this.tasks
        .all()
        .filter(isOpen)
        .map((task) => task.agentTypeId),
    );
    const done = types.filter((type) => type.temporary && !inUse.has(type.id));
    if (done.length === 0) return Ok(undefined);
    const [people, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    for (const type of done) {
      for (const person of people.filter((one) => one.agentTypeId === type.id)) await this.staffService.fire(person.id);
      const [, failure] = await this.agentTypes.remove(type.id);
      if (failure) return Fail(failure);
    }
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }
}
