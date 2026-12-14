import type { Floor } from '../../domain/models/floor/Floor';
import type { StaffMember } from '../../domain/models/staff/StaffMember';
import { ownFolder } from '../../domain/models/task/Task';
import type { Repository } from '../../domain/ports/Repository';
import type { IdGenerator } from '../../domain/ports/System';
import type { PermissionDesk } from '../../domain/services/tasks/PermissionDesk';
import type { TaskJournal } from '../../domain/services/tasks/TaskJournal';
import type { TerminalAccess, TerminalSeat } from './TerminalTools';

/** A task's place at its floor terminal: the floor, its person's name, its worktree or copy, or else the floor folder. */
export class TaskTerminalAccess implements TerminalAccess {
  constructor(
    private readonly journal: Pick<TaskJournal, 'get'>,
    private readonly floors: Repository<Floor>,
    private readonly staff: Repository<StaffMember>,
    private readonly permissions: Pick<PermissionDesk, 'ask'>,
    private readonly ids: IdGenerator,
  ) {}

  async seat(taskId: string): Promise<TerminalSeat | undefined> {
    const task = this.journal.get(taskId);
    if (!task) return undefined;
    const [floor] = await this.floors.get(task.floorId);
    if (!floor) return undefined;
    const [person] = task.staffId ? await this.staff.get(task.staffId) : [undefined];
    return { floorId: floor.id, name: person?.name ?? 'An agent', cwd: ownFolder(task) ?? floor.path };
  }

  async approve(taskId: string, title: string, detail: string): Promise<boolean> {
    const decision = await this.permissions.ask(taskId, {
      id: this.ids.newId(),
      title,
      toolKind: 'execute',
      detail,
      options: [
        { id: 'allow', name: 'Allow', kind: 'allow_once' },
        { id: 'reject', name: 'Reject', kind: 'reject_once' },
      ],
    });
    return decision.outcome === 'selected' && decision.optionId === 'allow';
  }
}
