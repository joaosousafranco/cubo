import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IntendedChanges } from '../../models/IntendedChanges';
import type { Task } from '../../models/Task';
import type { TaskCard } from '../../models/TaskCard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskCards } from '../../models/TaskCard';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FilesService } from '../files-service/FilesService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SpecChangeService } from '../spec-change-service/SpecChangeService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

export const CARDS_MAX = 40;

type CachedFiles = { readonly updatedAt: string; readonly files: readonly string[] };

/**
 * The director's cards of a floor's open tasks, with each task's touched files kept until it changes and the spec
 * requirements its tree's intended change touches. The director's own
 * tasks are left out: the desk, and any older task of theirs.
 */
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
    private readonly floors: FloorsRepository,
    private readonly specChanges: SpecChangeService,
    private readonly intended: IntendedChanges,
  ) {}

  async cardsOf(floorId: string): Promise<readonly TaskCard[]> {
    const director = await this.directorOf(floorId);
    const open = this.journal
      .all()
      .filter((task) => task.floorId === floorId && this.onBoard(task, director))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, CARDS_MAX);
    return Promise.all(open.map((task) => this.card(task)));
  }

  async cardOf(taskId: string): Promise<TaskCard | undefined> {
    const task = this.journal.get(taskId);
    if (!task) return undefined;
    return this.onBoard(task, await this.directorOf(task.floorId)) ? this.card(task) : undefined;
  }

  /** The person at the floor's head desk; nobody when the floor has none or cannot be read. */
  private async directorOf(floorId: string): Promise<string | undefined> {
    const [floor] = await this.floors.get(floorId);
    return floor?.lead?.staffId;
  }

  private onBoard(task: Task, director: string | undefined): boolean {
    return (
      !task.desk &&
      (director === undefined || task.staffId !== director) &&
      this.taskLifecycle.isOpen(task)
    );
  }

  private async card(task: Task): Promise<TaskCard> {
    const [person, type, files] = await Promise.all([
      this.personOf(task),
      this.typeOf(task),
      this.filesOf(task),
    ]);
    return this.taskCards.of(task, {
      ...(person ? { person } : {}),
      type,
      files,
      // The change is kept by its top-level task's id: a sub-task has none.
      requirements: this.intended.touched(this.specChanges.of(task.id)?.deltas ?? []),
    });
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

  /**
   * The files the task touched in its own folder. A task without one (in place, moved in, not started yet) has none: the
   * floor's folder holds everyone's changes. A read that failed is tried again next time.
   */
  private async filesOf(task: Task): Promise<readonly string[]> {
    if (!task.worktree && !task.copy) return [];
    const cached = this.files.get(task.id);
    if (cached?.updatedAt === task.updatedAt) return cached.files;
    const [artifacts] = await this.filesService.taskFiles(task.id);
    if (!artifacts) return [];
    const files = artifacts.files.map((file) => file.path);
    this.files.set(task.id, { updatedAt: task.updatedAt, files });
    return files;
  }
}
