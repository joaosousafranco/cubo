import type { DesignKind } from '@cubo/contract/kernel/Designs';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignsRepository } from '../../../repositories/designs-repository/DesignsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { DeckInput, Design, FeedbackPlace, MockupInput } from '../../models/Design';
import { DesignNotFoundFailure } from '../../models/DesignNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { DesignRules } from '../../models/DesignRules';
import { InvalidDesignFailure } from '../../models/InvalidDesignFailure';
import type { StorageFailure } from '../../models/StorageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskLifecycle } from '../../models/TaskLifecycle';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { type MessageFailure, TasksService } from '../tasks-service/TasksService';

export type DesignFailure =
  | DesignNotFoundFailure
  | InvalidDesignFailure
  | TaskNotFoundFailure
  | StorageFailure;

/**
 * The floors' mock-ups and decks. A task's agent draws one and draws it again over the same id; the user sees it in the
 * side pane, picks one of a mock-up's options, or sends feedback, which reach the task that drew it last.
 */
@Injectable()
export class DesignStudio {
  private readonly designs = new Map<string, Design>();

  constructor(
    private readonly repository: DesignsRepository,
    private readonly journal: TaskJournal,
    private readonly staff: StaffRepository,
    private readonly tasks: TasksService,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly designRules: DesignRules,
    private readonly taskLifecycle: TaskLifecycle,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [designs, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const design of designs) this.designs.set(design.id, design);
    return Ok(undefined);
  }

  /** Every design, the oldest first; those of one floor when it is given. */
  list(floorId?: string): readonly Design[] {
    return [...this.designs.values()]
      .filter((design) => floorId === undefined || design.floorId === floorId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /** One design, every page of it: the pane reads its pages from here. */
  get(designId: string): Result<Design, DesignNotFoundFailure> {
    const design = this.designs.get(designId);
    return design ? Ok(design) : Fail(new DesignNotFoundFailure(designId));
  }

  /** A task's agent draws a mock-up, or draws one of its floor's again. */
  async drawMockup(
    taskId: string,
    input: MockupInput & { readonly designId?: string },
  ): Promise<Result<Design, DesignFailure>> {
    const [options, invalid] = this.designRules.mockupOptions(input);
    if (invalid) return Fail(invalid);
    return this.draw(taskId, 'mockup', input, { options });
  }

  /** A task's agent draws a deck, or draws one of its floor's again; a slide may point to a mock-up of the floor. */
  async drawDeck(
    taskId: string,
    input: DeckInput & { readonly designId?: string },
  ): Promise<Result<Design, DesignFailure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const [slides, invalid] = this.designRules.deckSlides(input, this.list(task.floorId));
    if (invalid) return Fail(invalid);
    return this.draw(taskId, 'deck', input, { slides });
  }

  /** The user picks one of a mock-up's options: kept, and told to the task that drew it while it is open. */
  async vote(
    designId: string,
    optionId: string,
    note?: string,
  ): Promise<Result<void, DesignFailure | MessageFailure>> {
    const [design, notFound] = this.get(designId);
    if (notFound) return Fail(notFound);
    const [voted, invalid] = this.designRules.voteOn(design, optionId, note, this.clock.now());
    if (invalid) return Fail(invalid);
    const [, failure] = await this.keep(voted);
    if (failure) return Fail(failure);
    const task = this.journal.get(design.taskId);
    return task && this.taskLifecycle.isOpen(task)
      ? this.tasks.send(task.id, this.designRules.voteMessage(voted))
      : Ok(undefined);
  }

  /** The user's feedback on a design, and where on it, goes to the task that drew it; a closed task hears nothing. */
  async feedback(
    designId: string,
    text: string,
    place?: FeedbackPlace,
  ): Promise<Result<void, DesignFailure | MessageFailure>> {
    const [design, notFound] = this.get(designId);
    if (notFound) return Fail(notFound);
    if (text.trim().length === 0) return Fail(new InvalidDesignFailure('Say what to change.'));
    const task = this.journal.get(design.taskId);
    if (!task || !this.taskLifecycle.isOpen(task)) {
      return Fail(
        new InvalidDesignFailure(
          `The task that drew ${design.title} is over: start a new task to change it.`,
        ),
      );
    }
    return this.tasks.send(task.id, this.designRules.feedbackMessage(design, text, place));
  }

  /** The user lets a design go. */
  async remove(designId: string): Promise<Result<void, DesignNotFoundFailure | StorageFailure>> {
    if (!this.designs.has(designId)) return Fail(new DesignNotFoundFailure(designId));
    const [, failure] = await this.repository.remove(designId);
    if (failure) return Fail(failure);
    this.designs.delete(designId);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  private async draw(
    taskId: string,
    kind: DesignKind,
    input: { readonly title: string; readonly designId?: string },
    pages: Pick<Design, 'options'> | Pick<Design, 'slides'>,
  ): Promise<Result<Design, DesignFailure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const earlier = input.designId ? this.designs.get(input.designId) : undefined;
    if (input.designId && earlier?.floorId !== task.floorId) {
      return Fail(
        new InvalidDesignFailure(
          `No design ${input.designId} on this floor: leave the id out to draw a new one.`,
        ),
      );
    }
    const [person] = task.staffId ? await this.staff.get(task.staffId) : [undefined];
    const [design, invalid] = this.designRules.drawDesign(
      {
        id: earlier?.id ?? this.ids.newId('drawing'),
        floorId: task.floorId,
        kind,
        title: input.title,
        taskId,
        by: person?.name ?? task.agentTypeId,
        ...pages,
        now: this.clock.now(),
      },
      earlier,
    );
    if (invalid) return Fail(invalid);
    const [, failure] = await this.keep(design);
    return failure ? Fail(failure) : Ok(design);
  }

  private async keep(design: Design): Promise<Result<void, StorageFailure>> {
    const [, failure] = await this.repository.save(design);
    if (failure) return Fail(failure);
    this.designs.set(design.id, design);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }
}
