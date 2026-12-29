import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import type { WorkshopKind, WorkshopPreferences } from '@cubo/contract/kernel/Workshops';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WrittenOutTexts } from '@cubo/contract/kernel/WrittenOutTexts';
import type { Failure } from '@jsfsi-core/ts-crossplatform';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessesRepository } from '../../../repositories/harnesses-repository/HarnessesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorChatText } from '../../models/FloorChatText';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
import type { InvalidChatMessageFailure } from '../../models/InvalidChatMessageFailure';
import type { PermissionDecision } from '../../models/PermissionPolicy';
import type { StorageFailure } from '../../models/StorageFailure';
import type { AgentPermissionRequest, PermissionRequest } from '../../models/Task';
import { DRAFT_FILES, type Workshop } from '../../models/Workshop';
import { WorkshopBusyFailure } from '../../models/WorkshopBusyFailure';
import { WorkshopDraftFailure } from '../../models/WorkshopDraftFailure';
import { WorkshopNotFoundFailure } from '../../models/WorkshopNotFoundFailure';
import { WorkshopQuestionFailure } from '../../models/WorkshopQuestionFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkshopRules } from '../../models/WorkshopRules';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import {
  AgentRuntime,
  type AgentSession,
  type ConnectionFailure,
  REACH_UNHEEDED,
} from '../../ports/AgentRuntime';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeEvents } from '../../ports/OfficeEvents';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { Clock, IdGenerator } from '../../ports/System';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkshopFolders } from '../../ports/WorkshopFolders';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { OfficeWorkshopLibrary } from '../office-workshop-library/OfficeWorkshopLibrary';
import type { SessionContext } from '../session-contexts/SessionContexts';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkshopContexts } from '../session-contexts/WorkshopContexts';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskPrompts } from '../task-prompts/TaskPrompts';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { WorkshopTranscriptBook } from '../workshop-transcript-book/WorkshopTranscriptBook';

/** What a workshop shows: whether its agent is answering, and the question it waits on the user for, if any. */
export type WorkshopState = Workshop &
  SessionContext & { readonly working: boolean; readonly question?: PermissionRequest };

type Pending = {
  readonly question: PermissionRequest;
  readonly resolve: (decision: PermissionDecision) => void;
};

export type WorkshopStartOptions = {
  readonly floorId?: string;
  readonly targetId?: string;
  /** What the user chose in the form: told to the agent with their first message, never shown in the transcript. */
  readonly preferences?: WorkshopPreferences;
};

type StartFailure =
  InvalidChatMessageFailure | HarnessNotFoundFailure | StorageFailure | ConnectionFailure | Failure;

/**
 * The floor id workshops' conversations are kept under. Workshops are office-wide and their conversations live in memory,
 * whatever the floor; the id is still a safe one, as a store that kept them in files would need.
 */
const WORKSHOPS_FLOOR = 'workshops';

/**
 * The workshops: conversations in which the office's harness writes an agent type, a skill or a guard rail with the user,
 * in a scratch folder of each. Its agent may read and search, and write only in its folder. After each turn the office
 * reads the draft; Save puts it in the library (checked like any edit) and ends the workshop; Close deletes it.
 */
@Injectable()
export class Workshops {
  private readonly workshops = new Map<string, Workshop>();
  private readonly sessions = new Map<string, AgentSession>();
  private readonly working = new Set<string>();
  private readonly questions = new Map<string, Pending>();

  constructor(
    private readonly folders: WorkshopFolders,
    private readonly library: OfficeWorkshopLibrary,
    private readonly harnesses: HarnessesRepository,
    private readonly runtime: AgentRuntime,
    private readonly settings: SettingsService,
    private readonly book: WorkshopTranscriptBook,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly prompts: TaskPrompts,
    private readonly floorChatText: FloorChatText,
    private readonly workshopRules: WorkshopRules,
    private readonly contexts: WorkshopContexts,
    private readonly written: WrittenOutTexts,
  ) {}

  /** Clears what a run that ended left behind. */
  sweep(): Promise<void> {
    return this.folders.clear();
  }

  /** The workshops, newest first. */
  list(): readonly WorkshopState[] {
    return [...this.workshops.values()]
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((workshop) => {
        const pending = this.questions.get(workshop.id);
        return {
          ...workshop,
          ...this.contexts.of(workshop.id),
          working: this.working.has(workshop.id),
          ...(pending ? { question: pending.question } : {}),
        };
      });
  }

  transcript(
    workshopId: string,
  ): Promise<Result<readonly TranscriptEntry[], WorkshopNotFoundFailure | StorageFailure>> {
    if (!this.workshops.has(workshopId))
      return Promise.resolve(Fail(new WorkshopNotFoundFailure(workshopId)));
    return this.book.read(WORKSHOPS_FLOOR, workshopId);
  }

  /** A new workshop, which starts with the user's first message; one whose agent cannot start leaves nothing behind. */
  async start(
    kind: WorkshopKind,
    raw: string,
    options: WorkshopStartOptions = {},
  ): Promise<Result<Workshop, StartFailure>> {
    const [text, invalid] = this.floorChatText.chatText(raw);
    if (invalid) return Fail(invalid);
    let base: string | undefined;
    if (options.targetId) {
      const [read, readFailure] = await this.library.read(kind, options.targetId);
      if (readFailure) return Fail(readFailure);
      base = read;
    }
    const harnessId = this.settings.current().officeHarnessId;
    const [harness, harnessFailure] = await this.harnesses.get(harnessId);
    if (harnessFailure) return Fail(harnessFailure);
    if (!harness) return Fail(new HarnessNotFoundFailure(harnessId));
    const id = this.ids.newId('workshop');
    const [folder, folderFailure] = await this.folders.create(id);
    if (folderFailure) return Fail(folderFailure);
    if (base !== undefined) {
      const [, writeFailure] = await this.folders.write(folder, DRAFT_FILES[kind], base);
      if (writeFailure) return this.abandoned(folder, writeFailure);
    }
    const [session, failure] = await this.runtime.openSession({
      harness,
      cwd: folder,
      instructions: this.workshopRules.workshopPersona(
        kind,
        base,
        await this.library.context(kind),
      ),
      listener: {
        onActivity: (activity) => {
          if (
            activity.type === 'message' ||
            activity.type === 'tool' ||
            activity.type === 'notice'
          ) {
            this.book.record(WORKSHOPS_FLOOR, id, activity);
          }
          // Before the workshop is kept its agent says nothing of its context; after it closed, what it says is moot.
          if (!this.workshops.has(id)) return;
          if (activity.type === 'compaction') this.book.record(WORKSHOPS_FLOOR, id, activity);
          if (this.contexts.apply(id, activity)) this.events.publish({ type: 'office.changed' });
        },
        onReach: REACH_UNHEEDED,
        onPermission: async (request) =>
          request.question ? this.asked(id, request) : this.decided(id, request, folder, kind),
      },
    });
    if (failure) return this.abandoned(folder, failure);
    const secretFields =
      base !== undefined ? await this.library.secretFields(kind, base, options.targetId) : [];
    const workshop: Workshop = {
      id,
      kind,
      title: this.workshopRules.workshopTitle(kind, base, this.floorChatText.chatTitleFrom(text)),
      folder,
      startedAt: this.clock.now(),
      ...(options.floorId ? { floorId: options.floorId } : {}),
      ...(options.targetId ? { targetId: options.targetId } : {}),
      ...(base !== undefined ? { base, draft: base } : {}),
      ...(secretFields.length > 0 ? { secretFields } : {}),
    };
    this.workshops.set(id, workshop);
    this.sessions.set(id, session);
    void this.turn(
      workshop,
      session,
      text,
      options.preferences ? this.workshopRules.preferencesNote(options.preferences) : undefined,
    );
    return Ok(workshop);
  }

  /** Marks the conversation: the message that follows did not come from the paired console. */
  markNotFromConsole(workshopId: string): void {
    if (this.workshops.has(workshopId))
      this.book.add(WORKSHOPS_FLOOR, workshopId, { kind: 'unpaired' });
  }

  /** Another message for the workshop's agent; refused while it still answers. */
  async send(
    workshopId: string,
    raw: string,
  ): Promise<
    Result<void, InvalidChatMessageFailure | WorkshopNotFoundFailure | WorkshopBusyFailure>
  > {
    const [text, invalid] = this.floorChatText.chatText(raw);
    if (invalid) return Fail(invalid);
    const workshop = this.workshops.get(workshopId);
    if (!workshop) return Fail(new WorkshopNotFoundFailure(workshopId));
    if (this.working.has(workshopId)) return Fail(new WorkshopBusyFailure(workshopId));
    void this.turn(workshop, this.sessions.get(workshopId)!, text);
    return Ok(undefined);
  }

  /** The user's pick for the question the workshop's agent asked. */
  answer(
    workshopId: string,
    cardId: string,
    optionId: string,
  ): Result<void, WorkshopNotFoundFailure | WorkshopQuestionFailure> {
    if (!this.workshops.has(workshopId)) return Fail(new WorkshopNotFoundFailure(workshopId));
    const pending = this.questions.get(workshopId);
    if (
      pending?.question.id !== cardId ||
      !pending.question.options.some((option) => option.id === optionId)
    ) {
      return Fail(new WorkshopQuestionFailure(workshopId, optionId));
    }
    this.answered(workshopId, { outcome: 'selected', optionId });
    return Ok(undefined);
  }

  /** Stops the answer being written; the workshop waits for the next message. */
  async stop(workshopId: string): Promise<Result<void, WorkshopNotFoundFailure>> {
    const session = this.sessions.get(workshopId);
    if (!session) return Fail(new WorkshopNotFoundFailure(workshopId));
    this.answered(workshopId, { outcome: 'cancelled' });
    if (this.working.has(workshopId)) await session.cancel();
    return Ok(undefined);
  }

  /**
   * Saves the draft in the library and ends the workshop; a draft the library refuses keeps it open. `secrets` are the
   * values the user typed for its secret fields: they go to the library and nowhere else, and are not kept.
   */
  async save(
    workshopId: string,
    secrets?: Readonly<Record<string, string>>,
  ): Promise<Result<{ id: string }, WorkshopNotFoundFailure | WorkshopDraftFailure | Failure>> {
    const workshop = this.workshops.get(workshopId);
    if (!workshop) return Fail(new WorkshopNotFoundFailure(workshopId));
    if (!workshop.draft?.trim()) return Fail(new WorkshopDraftFailure('Nothing is written yet.'));
    const [saved, failure] = await this.library.save(workshop.kind, workshop.draft, {
      targetId: workshop.targetId,
      floorId: workshop.floorId,
      secrets,
    });
    if (failure) return Fail(failure);
    await this.removed(workshopId);
    return Ok(saved);
  }

  /** Ends a workshop: its agent closes and its folder, with whatever was not saved, is deleted. */
  async close(workshopId: string): Promise<Result<void, WorkshopNotFoundFailure>> {
    if (!this.workshops.has(workshopId)) return Fail(new WorkshopNotFoundFailure(workshopId));
    await this.removed(workshopId);
    return Ok(undefined);
  }

  async shutdown(): Promise<void> {
    for (const id of [...this.workshops.keys()]) await this.removed(id);
  }

  private async turn(
    workshop: Workshop,
    session: AgentSession,
    text: string,
    note?: string,
  ): Promise<void> {
    this.working.add(workshop.id);
    this.book.add(WORKSHOPS_FLOOR, workshop.id, { kind: 'user', text });
    this.events.publish({ type: 'office.changed' });
    const [end, failure] = await session.prompt([
      { type: 'text', text: note ? `${note}\n\n${text}` : text },
    ]);
    this.working.delete(workshop.id);
    if (!this.workshops.has(workshop.id)) return;
    if (failure) {
      this.book.record(WORKSHOPS_FLOOR, workshop.id, {
        type: 'notice',
        severity: 'error',
        text: failure.message,
      });
    } else {
      const notice = this.prompts.noticeForStopReason(end.stopReason);
      if (notice)
        this.book.record(WORKSHOPS_FLOOR, workshop.id, {
          type: 'notice',
          severity: 'warning',
          text: notice,
        });
    }
    const draft = await this.folders.read(workshop.folder, DRAFT_FILES[workshop.kind]);
    const secretFields = await this.library.secretFields(workshop.kind, draft, workshop.targetId);
    const now = this.workshops.get(workshop.id);
    if (!now) return;
    const { secretFields: _asked, ...rest } = now;
    this.workshops.set(workshop.id, {
      ...rest,
      title: this.workshopRules.workshopTitle(now.kind, draft, now.title),
      ...(draft !== undefined ? { draft } : {}),
      ...(secretFields.length > 0 ? { secretFields } : {}),
    });
    this.events.publish({ type: 'office.changed' });
  }

  /** The office answers a write on its own: a refused one is said in the conversation, as nobody was asked. */
  private decided(
    workshopId: string,
    request: AgentPermissionRequest,
    folder: string,
    kind: WorkshopKind,
  ): PermissionDecision {
    const decision = this.workshopRules.workshopDecision(request, folder, kind);
    if (this.workshopRules.refusedWrite(request, decision)) {
      this.book.record(WORKSHOPS_FLOOR, workshopId, {
        type: 'notice',
        severity: 'warning',
        text: this.workshopRules.unreadOnly(request, folder, kind)
          ? 'office:workshop-write-refused-size'
          : 'office:workshop-write-refused',
      });
    }
    return decision;
  }

  /** Holds the agent's question until the user picks an answer, or the workshop stops or ends. */
  private asked(workshopId: string, request: AgentPermissionRequest): Promise<PermissionDecision> {
    this.answered(workshopId, { outcome: 'cancelled' });
    const {
      command: _command,
      commandContext: _context,
      commandLabel: _label,
      otherShell: _shell,
      caretless: _caretless,
      commandParts: _parts,
      asAsked: _asAsked,
      reportedKind: _reportedKind,
      unlocated: _unlocated,
      locations: _locations,
      destinations: _destinations,
      wholeDetail: _wholeDetail,
      ...asked
    } = request;
    // For reading only, as on a task's card: the answer goes back by the option's id.
    const { title, detail } = asked;
    const shown = {
      ...asked,
      title: this.written.writtenOut(title),
      ...(detail === undefined ? {} : { detail: this.written.writtenOut(detail) }),
    };
    return new Promise((resolve) => {
      this.questions.set(workshopId, {
        question: { ...shown, id: this.ids.newId('permission'), requestedAt: this.clock.now() },
        resolve,
      });
      this.events.publish({ type: 'office.changed' });
    });
  }

  private answered(workshopId: string, decision: PermissionDecision): void {
    const pending = this.questions.get(workshopId);
    if (!pending) return;
    this.questions.delete(workshopId);
    pending.resolve(decision);
    this.events.publish({ type: 'office.changed' });
  }

  private async abandoned<F extends Failure>(
    folder: string,
    failure: F,
  ): Promise<Result<never, F>> {
    await this.folders.remove(folder);
    return Fail(failure);
  }

  private async removed(workshopId: string): Promise<void> {
    const workshop = this.workshops.get(workshopId)!;
    const session = this.sessions.get(workshopId)!;
    this.workshops.delete(workshopId);
    this.sessions.delete(workshopId);
    this.working.delete(workshopId);
    this.contexts.remove(workshopId);
    this.answered(workshopId, { outcome: 'cancelled' });
    await session.close();
    await this.folders.remove(workshop.folder);
    this.book.remove(WORKSHOPS_FLOOR, workshopId);
    this.events.publish({ type: 'office.changed' });
  }
}
