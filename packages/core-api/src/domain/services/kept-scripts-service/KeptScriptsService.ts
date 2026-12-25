import {
  MAX_SCRIPT_PROPOSALS,
  SCRIPT_STAGING,
  type ScriptScope,
  type ScriptSource,
} from '@cubo/contract/kernel/KeptScripts';
import { Fail, type Failure, isFailure, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { KeptScriptsRepository } from '../../../repositories/kept-scripts-repository/KeptScriptsRepository';
import { FileNotFoundFailure } from '../../models/FileNotFoundFailure';
import {
  InvalidKeptScriptFailure,
  type KeptScriptSubject,
  type KeptScriptWhy,
} from '../../models/InvalidKeptScriptFailure';
import type { KeptScript } from '../../models/KeptScript';
import { KeptScriptNotFoundFailure } from '../../models/KeptScriptNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  KeptScripts,
  type ScriptDetails,
  type ScriptProposalInput,
} from '../../models/KeptScripts';
import type { StorageFailure } from '../../models/StorageFailure';
import type { Task } from '../../models/Task';
import { TaskNotFoundFailure } from '../../models/TaskNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { KeptScriptFiles } from '../../ports/KeptScriptFiles';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkspaceFiles } from '../../ports/WorkspaceFiles';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskTerminalAccess } from '../task-terminal-access/TaskTerminalAccess';

/** Ends a wait on a change, whatever the change gave. */
const settled = (): void => undefined;

type Changed<T = KeptScript> = Result<
  T,
  InvalidKeptScriptFailure | KeptScriptNotFoundFailure | StorageFailure
>;

/**
 * Scripts kept for later tasks. A person proposes one they wrote in their task's folder; you keep, change or drop it. A kept
 * script's file lives in the office's data folder, its floor's or the one every floor sees, and every new task on a floor
 * starts with the list of what it may run. A script whose file is gone is missing: listed for you, never for a task.
 */
@Injectable()
export class KeptScriptsService {
  private readonly scripts = new Map<string, KeptScript>();
  private readonly missing = new Set<string>();
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly repository: KeptScriptsRepository,
    private readonly files: KeptScriptFiles,
    private readonly workspace: WorkspaceFiles,
    private readonly access: TaskTerminalAccess,
    private readonly journal: TaskJournal,
    private readonly floors: FloorsRepository,
    private readonly ids: IdGenerator,
    private readonly events: OfficeEvents,
    private readonly clock: Clock,
    private readonly keptScripts: KeptScripts,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [scripts, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const script of scripts) {
      this.scripts.set(script.id, script);
      if (script.kept && !(await this.files.exists(this.place(script), script.file))) {
        this.missing.add(script.id);
      }
    }
    return Ok(undefined);
  }

  /** Every script and proposal, oldest first. */
  list(): KeptScript[] {
    return [...this.scripts.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /** Whether a kept script's file is gone, as the office last looked. */
  isMissing(scriptId: string): boolean {
    return this.missing.has(scriptId);
  }

  /** A kept script's full path; a proposal has none yet. */
  pathOf(script: KeptScript): string | undefined {
    return script.kept ? this.files.pathOf(this.place(script), script.file) : undefined;
  }

  /**
   * A person proposes keeping a script they wrote in their task's folder. Its text is read now, so what you keep is what
   * they proposed; a name the floor already sees makes it a new version of that script. At most
   * {@link MAX_SCRIPT_PROPOSALS} per task.
   */
  propose(
    taskId: string,
    input: ScriptProposalInput,
    personName?: string,
  ): Promise<Result<KeptScript, Failure>> {
    return this.serial(() => this.proposeNow(taskId, input, personName));
  }

  private async proposeNow(
    taskId: string,
    input: ScriptProposalInput,
    personName?: string,
  ): Promise<Result<KeptScript, Failure>> {
    const task = this.journal.get(taskId);
    if (!task) return Fail(new TaskNotFoundFailure(taskId));
    const proposed = this.list().filter(
      (script) => script.source.kind === 'task' && script.source.taskId === taskId,
    );
    if (proposed.length >= MAX_SCRIPT_PROPOSALS) {
      return this.refuse('proposals', `A task proposes at most ${MAX_SCRIPT_PROPOSALS} scripts.`);
    }
    const [read, invalid] = this.keptScripts.readProposal(input);
    if (invalid) return Fail(invalid);
    const seat = await this.access.seat(taskId);
    if (!seat) return Fail(new TaskNotFoundFailure(taskId));
    const [resolved, gone] = await this.workspace.resolve(seat.cwd, read.stagedPath);
    if (gone)
      return this.refuse('unreadable', `The office cannot read ${read.stagedPath} in your folder.`);
    if (resolved !== read.stagedPath) {
      return this.refuse(
        'link',
        `The script must be a file in ${SCRIPT_STAGING}/ in your folder, not a link to one elsewhere.`,
      );
    }
    const [content, unreadable] = await this.workspace.read(seat.cwd, read.stagedPath);
    if (unreadable) {
      return this.refuse('unreadable', `The office cannot read ${read.stagedPath} in your folder.`);
    }
    const [text, notText] = this.keptScripts.readContent(content);
    if (notText) return Fail(notText);
    const replaced = this.keptScripts.matching(this.list(), task.floorId, read.name);
    const source: ScriptSource = {
      kind: 'task',
      taskId,
      title: task.title,
      ...(personName ? { name: personName } : {}),
    };
    const now = this.clock.now();
    return this.save({
      id: this.ids.newId('script'),
      floorId: task.floorId,
      scope: 'floor',
      name: read.name,
      file: this.keptScripts.fileOf(read.name, read.extension),
      description: read.description,
      usage: read.usage,
      ...(read.saves ? { saves: read.saves } : {}),
      ...(read.uses ? { uses: read.uses } : {}),
      source,
      kept: false,
      ...(replaced ? { replaces: replaced.id } : {}),
      text,
      stagedPath: read.stagedPath,
      taskId,
      createdAt: now,
      updatedAt: now,
    });
  }

  /**
   * Keeps a proposal: writes its file, then its record. A new version takes the old script's place and id, with its own text,
   * what it does and how it runs. The staged file in the task's folder is tidied away.
   */
  keep(scriptId: string): Promise<Changed> {
    return this.serial(() => this.keepNow(scriptId));
  }

  private async keepNow(scriptId: string): Promise<Changed> {
    const script = this.scripts.get(scriptId);
    if (!script) return Fail(new KeptScriptNotFoundFailure(scriptId));
    if (script.kept) return Ok(script);
    // Matched again now: the script it replaced may have been renamed, and another kept since under its name.
    const old = this.keptScripts.matching(this.list(), script.floorId, script.name);
    const [kept, failure] = await (old ? this.keepVersion(script, old) : this.keepNew(script));
    if (failure) return Fail(failure);
    await this.tidy(script);
    this.events.publish({ type: 'office.changed' });
    return Ok(kept);
  }

  /** Drops a proposal and tidies its staged file away. */
  drop(scriptId: string): Promise<Changed<void>> {
    return this.serial(() => this.dropNow(scriptId));
  }

  private async dropNow(scriptId: string): Promise<Changed<void>> {
    const script = this.scripts.get(scriptId);
    if (!script) return Fail(new KeptScriptNotFoundFailure(scriptId));
    if (script.kept)
      return this.refuse('dropKept', 'Only a proposal is dropped; remove a kept script.');
    const [, failure] = await this.forget(script);
    if (failure) return Fail(failure);
    await this.tidy(script);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /** You changed a script's name, what it does or how it runs; a kept script's file follows its name. */
  update(scriptId: string, input: ScriptDetails): Promise<Changed> {
    return this.serial(() => this.updateNow(scriptId, input));
  }

  private async updateNow(scriptId: string, input: ScriptDetails): Promise<Changed> {
    const script = this.scripts.get(scriptId);
    if (!script) return Fail(new KeptScriptNotFoundFailure(scriptId));
    const [details, invalid] = this.keptScripts.readDetails(input);
    if (invalid) return Fail(invalid);
    const file = this.keptScripts.fileOf(details.name, this.extensionOf(script.file));
    const changed: KeptScript = {
      ...script,
      ...details,
      file,
      updatedAt: this.clock.now(),
    };
    if (!script.kept) {
      const { replaces: _, ...proposal } = changed;
      const replaced = this.keptScripts.matching(this.list(), script.floorId, details.name);
      return this.save(replaced ? { ...proposal, replaces: replaced.id } : proposal);
    }
    if (file === script.file) return this.save(changed);
    if (this.missing.has(script.id)) return this.refuseMissing();
    if (this.taken(changed)) return this.refuseTaken(details.name);
    const place = this.place(script);
    const [, failure] = await this.files.move(place, script.file, place, file);
    if (failure) return Fail(failure);
    const saved = await this.save(changed);
    if (saved[1]) await this.files.move(place, file, place, script.file);
    return saved;
  }

  /** Moves a script to every floor, or back to its own; refused while a floor keeps its own script of that name. */
  setScope(scriptId: string, scope: ScriptScope): Promise<Changed> {
    return this.serial(() => this.setScopeNow(scriptId, scope));
  }

  private async setScopeNow(scriptId: string, scope: ScriptScope): Promise<Changed> {
    const script = this.scripts.get(scriptId);
    if (!script) return Fail(new KeptScriptNotFoundFailure(scriptId));
    if (script.scope === scope) return Ok(script);
    const changed: KeptScript = { ...script, scope, updatedAt: this.clock.now() };
    if (!script.kept) return this.save(changed);
    if (this.missing.has(script.id)) return this.refuseMissing();
    if (scope === 'floor') {
      const [home] = await this.floors.get(script.floorId);
      if (!home) {
        return this.refuse(
          'floorGone',
          'The floor this script came from is gone, so it stays shared with every floor.',
        );
      }
    }
    const floorId = this.keptScripts.scopeClash(this.list(), script, scope);
    if (floorId) {
      const [floor] = await this.floors.get(floorId);
      const named = floor?.name ?? floorId;
      return this.refuse(
        'clash',
        `The floor ${named} keeps its own script named ${script.name}. Rename one of them first.`,
        { floor: named, script: script.name },
      );
    }
    const [, failure] = await this.files.move(
      this.place(script),
      script.file,
      this.place(changed),
      script.file,
    );
    if (failure) return Fail(failure);
    const saved = await this.save(changed);
    if (saved[1])
      await this.files.move(this.place(changed), script.file, this.place(script), script.file);
    return saved;
  }

  /** Removes a kept script's file, then its record; a proposal is dropped. */
  remove(scriptId: string): Promise<Changed<void>> {
    return this.serial(() => this.removeNow(scriptId));
  }

  private async removeNow(scriptId: string): Promise<Changed<void>> {
    const script = this.scripts.get(scriptId);
    if (!script) return Fail(new KeptScriptNotFoundFailure(scriptId));
    if (!script.kept) return this.dropNow(scriptId);
    const [, gone] = await this.files.remove(this.place(script), script.file);
    if (gone) return Fail(gone);
    const [, failure] = await this.forget(script);
    if (failure) return Fail(failure);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /** A proposal's text as it was proposed, or a kept script's file; reading it tells whether the file is there. */
  async text(
    scriptId: string,
  ): Promise<Result<string, KeptScriptNotFoundFailure | StorageFailure>> {
    const script = this.scripts.get(scriptId);
    if (!script) return Fail(new KeptScriptNotFoundFailure(scriptId));
    if (!script.kept) return Ok(script.text ?? '');
    const [text, failure] = await this.files.read(this.place(script), script.file);
    if (isFailure(FileNotFoundFailure)(failure)) {
      this.markMissing(scriptId, true);
      return Fail(new KeptScriptNotFoundFailure(scriptId));
    }
    if (failure) return Fail(failure);
    this.markMissing(scriptId, false);
    return Ok(text);
  }

  /** The block a task's first prompt carries: the kept scripts its floor sees whose files are there, as they are now. */
  async open(task: Pick<Task, 'floorId'>): Promise<string> {
    const visible: KeptScript[] = [];
    for (const script of this.keptScripts.visibleOn(this.list(), task.floorId)) {
      const there = await this.files.exists(this.place(script), script.file);
      this.markMissing(script.id, !there);
      if (there) visible.push(script);
    }
    return this.keptScripts.scriptsBlock(
      visible.map((script) => ({
        name: script.name,
        description: script.description,
        usage: script.usage,
        path: this.files.pathOf(this.place(script), script.file),
      })),
    );
  }

  /**
   * A floor is gone: its own scripts and proposals are forgotten; the scripts every floor sees stay. Their files go with the
   * floor's data folder, which the office removes as a whole.
   */
  removeFloor(floorId: string): Promise<void> {
    return this.serial(() => this.removeFloorNow(floorId));
  }

  private async removeFloorNow(floorId: string): Promise<void> {
    for (const script of this.list()) {
      if (script.floorId === floorId && (script.scope === 'floor' || !script.kept)) {
        await this.forget(script);
      }
    }
    this.events.publish({ type: 'office.changed' });
  }

  private async keepNew(script: KeptScript): Promise<Changed> {
    if (this.taken(script)) return this.refuseTaken(script.name);
    const { text, stagedPath: _, taskId: __, replaces: ___, ...rest } = script;
    const now = this.clock.now();
    const kept: KeptScript = { ...rest, kept: true, createdAt: now, updatedAt: now };
    const place = this.place(kept);
    const [, unwritten] = await this.files.write(place, kept.file, text ?? '');
    if (unwritten) return Fail(unwritten);
    const [, failure] = await this.repository.save(kept);
    if (failure) {
      await this.files.remove(place, kept.file);
      return Fail(failure);
    }
    this.scripts.set(kept.id, kept);
    this.missing.delete(kept.id);
    return Ok(kept);
  }

  private async keepVersion(script: KeptScript, old: KeptScript): Promise<Changed> {
    const place = this.place(old);
    const [, unwritten] = await this.files.write(place, script.file, script.text ?? '');
    if (unwritten) return Fail(unwritten);
    const { saves: _saves, uses: _uses, ...oldDetails } = old;
    const kept: KeptScript = {
      ...oldDetails,
      file: script.file,
      description: script.description,
      usage: script.usage,
      ...(script.saves ? { saves: script.saves } : {}),
      ...(script.uses ? { uses: script.uses } : {}),
      updatedAt: this.clock.now(),
    };
    const [, failure] = await this.repository.save(kept);
    if (failure) return Fail(failure);
    if (old.file !== script.file) await this.files.remove(place, old.file);
    this.scripts.set(kept.id, kept);
    this.missing.delete(kept.id);
    const [, unforgotten] = await this.forget(script);
    if (unforgotten) return Fail(unforgotten);
    return Ok(kept);
  }

  /** Whether another kept script the same tasks see has the script's name. */
  private taken(script: KeptScript): boolean {
    return this.list().some(
      (other) =>
        other.id !== script.id &&
        other.kept &&
        other.name === script.name &&
        (script.scope === 'global' || other.scope === 'global' || other.floorId === script.floorId),
    );
  }

  private refuseTaken<T>(name: string): Result<T, InvalidKeptScriptFailure> {
    return this.refuse(
      'taken',
      `A script named ${name} is already kept for this floor. Rename this one or drop it.`,
      { script: name },
    );
  }

  private async forget(script: KeptScript): Promise<Result<void, StorageFailure>> {
    const [, failure] = await this.repository.remove(script.id);
    if (failure) return Fail(failure);
    this.scripts.delete(script.id);
    this.missing.delete(script.id);
    return Ok(undefined);
  }

  /** Removes a proposal's staged file from its task's folder, when the task still has one; a failure changes nothing. */
  private async tidy(script: KeptScript): Promise<void> {
    if (!script.taskId || !script.stagedPath) return;
    const seat = await this.access.seat(script.taskId);
    if (!seat) return;
    // A staged file that became a link is left alone: removing it would remove what it points to.
    const [resolved] = await this.workspace.resolve(seat.cwd, script.stagedPath);
    if (resolved === script.stagedPath) await this.workspace.remove(seat.cwd, script.stagedPath);
  }

  private async save(script: KeptScript): Promise<Changed> {
    const [, failure] = await this.repository.save(script);
    if (failure) return Fail(failure);
    this.scripts.set(script.id, script);
    this.events.publish({ type: 'office.changed' });
    return Ok(script);
  }

  private place(script: KeptScript) {
    return this.keptScripts.placeOf(script);
  }

  private extensionOf(file: string): string {
    return file.slice(file.lastIndexOf('.') + 1);
  }

  private refuseMissing<T>(): Result<T, InvalidKeptScriptFailure> {
    return this.refuse('missing', 'The script’s file is gone: put it back, or remove the script.');
  }

  /** Records whether a kept script's file is gone; the windows hear of a change. */
  private markMissing(scriptId: string, missing: boolean): void {
    if (this.missing.has(scriptId) === missing) return;
    if (missing) this.missing.add(scriptId);
    else this.missing.delete(scriptId);
    this.events.publish({ type: 'office.changed' });
  }

  /** Runs one change after another, so two at once never both pass a check the other would fail. */
  private serial<T>(change: () => Promise<T>): Promise<T> {
    const run = this.queue.then(change);
    // The next change waits for this one however it ends.
    this.queue = run.then(settled, settled);
    return run;
  }

  private refuse<T>(
    why: KeptScriptWhy,
    message: string,
    subject?: KeptScriptSubject,
  ): Result<T, InvalidKeptScriptFailure> {
    return Fail(new InvalidKeptScriptFailure(message, why, subject));
  }
}
