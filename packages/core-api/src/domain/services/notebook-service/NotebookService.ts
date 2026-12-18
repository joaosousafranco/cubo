import { type EntrySource, MAX_PROPOSALS } from '@cubo/contract/kernel/Notebook';
import { Fail, type Failure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NotebookRepository } from '../../../repositories/notebook-repository/NotebookRepository';
import { InvalidNotebookEntryFailure } from '../../models/InvalidNotebookEntryFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { NotebookEntries } from '../../models/NotebookEntries';
import type { EntryInput, NotebookEntry } from '../../models/NotebookEntry';
import { NotebookEntryNotFoundFailure } from '../../models/NotebookEntryNotFoundFailure';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FileStamps } from '../../ports/FileStamps';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';

type Saved = Result<
  NotebookEntry,
  InvalidNotebookEntryFailure | NotebookEntryNotFoundFailure | StorageFailure
>;

/**
 * Each floor's notebook: what it learned. People propose entries when their task ends, you keep, edit or drop them, and
 * every new task on the floor starts with the kept ones. An entry counts the tasks that started with it, and one whose files
 * are gone is broken.
 */
@Injectable()
export class NotebookService {
  private readonly entries = new Map<string, NotebookEntry>();
  private readonly broken = new Set<string>();

  constructor(
    private readonly repository: NotebookRepository,
    private readonly floors: FloorsRepository,
    private readonly journal: TaskJournal,
    private readonly stamps: FileStamps,
    private readonly ids: IdGenerator,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly notebookEntries: NotebookEntries,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [entries, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const entry of entries) this.entries.set(entry.id, entry);
    await this.check(entries);
    return Ok(undefined);
  }

  /** Every floor's entries, oldest first. */
  list(): NotebookEntry[] {
    return [...this.entries.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /** Whether one of the entry's files is gone, as the notebook last looked. */
  isBroken(entryId: string): boolean {
    return this.broken.has(entryId);
  }

  /** What to point out about an entry: no task started with it for long, or one of its files is gone. */
  flags(entry: NotebookEntry): { readonly unused: boolean; readonly broken: boolean } {
    return {
      unused: this.notebookEntries.isUnused(entry, this.clock.now()),
      broken: this.broken.has(entry.id),
    };
  }

  /** A person proposes what their task taught the floor; it waits for you, at most {@link MAX_PROPOSALS} per task. */
  async propose(
    taskId: string,
    input: EntryInput,
    name?: string,
  ): Promise<Result<NotebookEntry, Failure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const proposed = this.list().filter(
      (entry) => entry.source.kind === 'task' && entry.source.taskId === taskId,
    );
    if (proposed.length >= MAX_PROPOSALS) {
      return Fail(
        new InvalidNotebookEntryFailure(`A task proposes at most ${MAX_PROPOSALS} entries.`),
      );
    }
    const source: EntrySource = {
      kind: 'task',
      taskId,
      title: task.title,
      ...(name ? { name } : {}),
    };
    return this.create(task.floorId, input, source, false);
  }

  /** You write an entry, or the interview found one: it is kept at once. */
  async add(
    floorId: string,
    input: EntryInput,
    source: EntrySource = { kind: 'you' },
  ): Promise<Result<NotebookEntry, Failure>> {
    const [floor, failure] = await this.floors.get(floorId);
    if (failure) return Fail(failure);
    if (!floor) return Fail(new InvalidNotebookEntryFailure('That floor is gone.'));
    return this.create(floorId, input, source, true);
  }

  /** You changed what an entry says; a proposal you edit stays one until you keep it. */
  async update(entryId: string, input: EntryInput): Promise<Saved> {
    const entry = this.entries.get(entryId);
    if (!entry) return Fail(new NotebookEntryNotFoundFailure(entryId));
    const [read, invalid] = this.notebookEntries.readEntry(input);
    if (invalid) return Fail(invalid);
    return this.save({ ...entry, ...read, updatedAt: this.clock.now() });
  }

  async keep(entryId: string): Promise<Saved> {
    const entry = this.entries.get(entryId);
    if (!entry) return Fail(new NotebookEntryNotFoundFailure(entryId));
    const now = this.clock.now();
    return this.save({
      ...entry,
      kept: true,
      createdAt: entry.kept ? entry.createdAt : now,
      updatedAt: now,
    });
  }

  async drop(
    entryId: string,
  ): Promise<Result<void, NotebookEntryNotFoundFailure | StorageFailure>> {
    if (!this.entries.has(entryId)) return Fail(new NotebookEntryNotFoundFailure(entryId));
    const [, failure] = await this.repository.remove(entryId);
    if (failure) return Fail(failure);
    this.entries.delete(entryId);
    this.broken.delete(entryId);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /**
   * The block a task's first prompt starts with: its floor's kept entries. Each counts the task as one more use. A sub-task
   * starts with them too: it works on the same floor.
   */
  open(task: Pick<Task, 'floorId'>): string {
    const kept = this.list().filter((entry) => entry.floorId === task.floorId && entry.kept);
    if (kept.length === 0) return '';
    const now = this.clock.now();
    for (const entry of kept) {
      const used = { ...entry, uses: entry.uses + 1, lastUsedAt: now };
      this.entries.set(entry.id, used);
      void this.repository.save(used);
    }
    this.events.publish({ type: 'office.changed' });
    return this.notebookEntries.notebookBlock(kept);
  }

  /** The brief of the task that writes the floor's kept entries into its agent instructions file; its work goes to review. */
  exportBrief(floorId: string): Result<string, InvalidNotebookEntryFailure> {
    const kept = this.list().filter((entry) => entry.floorId === floorId && entry.kept);
    return kept.length === 0
      ? Fail(new InvalidNotebookEntryFailure('The floor’s notebook has no kept entries yet.'))
      : Ok(this.notebookEntries.exportInstruction(kept));
  }

  /** Looks again at whether the entries' files are there. */
  async check(entries: readonly NotebookEntry[] = this.list()): Promise<void> {
    const [floors] = await this.floors.list();
    const roots = new Map((floors ?? []).map((floor) => [floor.id, floor.path]));
    for (const entry of entries) {
      const root = roots.get(entry.floorId);
      let gone = false;
      for (const path of root ? entry.paths : []) {
        if (!(await this.stamps.stamps(root!, [path])).trim()) gone = true;
      }
      if (gone) this.broken.add(entry.id);
      else this.broken.delete(entry.id);
    }
  }

  private async create(
    floorId: string,
    input: EntryInput,
    source: EntrySource,
    kept: boolean,
  ): Promise<Saved> {
    const [read, invalid] = this.notebookEntries.readEntry(input);
    if (invalid) return Fail(invalid);
    const now = this.clock.now();
    return this.save({
      id: this.ids.newId('note'),
      floorId,
      ...read,
      source,
      kept,
      uses: 0,
      createdAt: now,
      updatedAt: now,
    });
  }

  private async save(entry: NotebookEntry): Promise<Saved> {
    const [, failure] = await this.repository.save(entry);
    if (failure) return Fail(failure);
    this.entries.set(entry.id, entry);
    await this.check([entry]);
    this.events.publish({ type: 'office.changed' });
    return Ok(entry);
  }
}
