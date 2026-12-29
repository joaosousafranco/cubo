import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../../domain/models/TaskLifecycle';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { IdGenerator } from '../../../domain/ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PermissionDesk } from '../../../domain/services/permission-desk/PermissionDesk';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../../../domain/services/task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { ReviewInput } from '../../models/ReviewInput';

/** Where a task's agent stands: its floor, its name, the folder it works in. */
export type TerminalSeat = {
  readonly floorId: string;
  readonly name: string;
  readonly cwd: string;
};

/**
 * What a tool would do on a page or in a shell, each thing under its own name, for the rule reviewer. The same words
 * do something else when the page or the shell has moved on.
 */
export type LiveAction = {
  readonly tool: string;
  readonly input: Readonly<Record<string, unknown>>;
  /** Part of what it would do could not be read. */
  readonly unread?: true;
  /** Reads it anew, where what it is about can change while it is checked against the user's rules. */
  readonly again?: () => LiveAction;
  /** The address of the page it acts on an element of; the card shows it, and says when not all was read. */
  readonly page?: string;
};

/**
 * A task's place at its floor terminal and browser: the floor, its person's name, its worktree or copy, for a sub-task its
 * parent's, or else the floor folder; and how the tools ask the user before they act.
 */
@Injectable()
export class TaskTerminalAccess {
  constructor(
    private readonly journal: TaskJournal,
    private readonly floors: FloorsRepository,
    private readonly staff: StaffRepository,
    private readonly permissions: PermissionDesk,
    private readonly ids: IdGenerator,
    private readonly taskLifecycle: TaskLifecycle,
  ) {}

  async seat(taskId: string): Promise<TerminalSeat | undefined> {
    const task = this.journal.get(taskId);
    if (!task) return undefined;
    const [floor] = await this.floors.get(task.floorId);
    if (!floor) return undefined;
    const [person] = task.staffId ? await this.staff.get(task.staffId) : [undefined];
    const parent = task.parentTaskId ? this.journal.get(task.parentTaskId) : undefined;
    return {
      floorId: floor.id,
      name: person?.name ?? 'An agent',
      cwd: this.taskLifecycle.folderOf(task, parent) ?? floor.path,
    };
  }

  /** Asks the user, unless the task's run mode allows it; true when they allowed it. */
  async approve(taskId: string, title: string, detail: string): Promise<boolean> {
    return (await this.decide(taskId, title, detail)).allowed;
  }

  /** As approve, and says which limit, or what else, refused without asking the user. */
  async decide(
    taskId: string,
    title: string,
    detail: string,
    live?: LiveAction,
  ): Promise<{ readonly allowed: boolean; readonly limit?: string; readonly unasked?: string }> {
    const { linkAddress, formAddress } = live?.input ?? {};
    const decision = await this.permissions.ask(
      taskId,
      {
        id: this.ids.newId('permission'),
        title,
        toolKind: 'execute',
        detail,
        ...(typeof linkAddress === 'string' ? { linkAddress } : {}),
        ...(typeof formAddress === 'string' ? { formAddress } : {}),
        ...(live?.page ? { pageAddress: live.page } : {}),
        ...(live?.page && live.unread ? { pageUnread: true as const } : {}),
        options: [
          { id: 'allow', name: 'Allow', kind: 'allow_once' },
          { id: 'reject', name: 'Reject', kind: 'reject_once' },
        ],
      },
      // The title says what the office would do with the detail, so it is part of what the tool is given.
      live ? this.reviewOf(title, live) : { title, input: { command: title, detail } },
      ...(live?.again ? [this.reading(title, live.again)] : []),
    );
    return {
      allowed: decision.outcome === 'selected' && decision.optionId === 'allow',
      ...(decision.limit ? { limit: decision.limit } : {}),
      ...(decision.unasked ? { unasked: decision.unasked } : {}),
    };
  }

  /** What the rule reviewer is given of a live tool; the page is in its input already. */
  private reviewOf(
    title: string,
    { page: _page, again: _again, ...live }: LiveAction,
  ): ReviewInput {
    return { title, ...live, onceOnly: true };
  }

  private reading(title: string, again: () => LiveAction): () => ReviewInput {
    return () => this.reviewOf(title, again());
  }
}
