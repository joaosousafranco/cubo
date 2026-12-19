import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { Task } from '../../models/Task';
import type { TaskCard } from '../../models/TaskCard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskCards } from '../../models/TaskCard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FilesService } from '../files-service/FilesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

export const CARDS_MAX = 40;

type CachedFiles = { readonly updatedAt: string; readonly files: readonly string[] };

/** The director's cards of a floor's open tasks, the desk left out, with each task's touched files kept until it changes. */
@Injectable()
export class TaskCardBoard {
  private readonly files = new Map<string, CachedFiles>();

  constructor(
    private readonly journal: TaskJournal,
    private readonly filesService: FilesService,
    private readonly staff: StaffRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly taskLifecycle: TaskLifecycle,
    private readonly taskCards: TaskCards,
  ) {}

  async cardsOf(floorId: string): Promise<readonly TaskCard[]> {
    const open = this.journal
      .all()
      .filter((task) => task.floorId === floorId && this.onBoard(task))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, CARDS_MAX);
    return Promise.all(open.map((task) => this.card(task)));
  }

  async cardOf(taskId: string): Promise<TaskCard | undefined> {
    const task = this.journal.get(taskId);
    return task && this.onBoard(task) ? this.card(task) : undefined;
  }

  private onBoard(task: Task): boolean {
    return !task.desk && this.taskLifecycle.isOpen(task);
  }

  private async card(task: Task): Promise<TaskCard> {
    const [person, type, files] = await Promise.all([
      this.personOf(task),
      this.typeOf(task),
      this.filesOf(task),
    ]);
    return this.taskCards.of(task, { ...(person ? { person } : {}), type, files });
  }

  private async personOf(task: Task): Promise<string | undefined> {
    if (!task.staffId) return undefined;
    const [member] = await this.staff.get(task.staffId);
    return member?.name;
  }

  private async typeOf(task: Task): Promise<string> {
    const [type] = await this.agentTypes.get(task.agentTypeId);
    return type?.title ?? task.agentTypeId;
  }

  private async filesOf(task: Task): Promise<readonly string[]> {
    const cached = this.files.get(task.id);
    if (cached?.updatedAt === task.updatedAt) return cached.files;
    const [artifacts] = await this.filesService.taskFiles(task.id);
    const files = artifacts ? artifacts.files.map((file) => file.path) : [];
    this.files.set(task.id, { updatedAt: task.updatedAt, files });
    return files;
  }
}
