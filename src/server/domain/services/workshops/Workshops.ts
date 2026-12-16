import type { Failure } from '@jsfsi-core/ts-crossplatform';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import type { TranscriptEntry } from '#shared/kernel/Transcript';
import type { WorkshopKind } from '#shared/kernel/Workshops';

import { chatText, chatTitleFrom } from '../../models/floor/FloorChat';
import type { InvalidChatMessageFailure } from '../../models/floor/failures/InvalidChatMessageFailure';
import { HarnessNotFoundFailure } from '../../models/harness/failures/HarnessNotFoundFailure';
import type { Harness } from '../../models/harness/Harness';
import type { StorageFailure } from '../../models/shared/failures/StorageFailure';
import type { PermissionDecision } from '../../models/task/PermissionPolicy';
import type { PermissionRequest } from '../../models/task/Task';
import { WorkshopBusyFailure } from '../../models/workshop/failures/WorkshopBusyFailure';
import { WorkshopDraftFailure } from '../../models/workshop/failures/WorkshopDraftFailure';
import { WorkshopNotFoundFailure } from '../../models/workshop/failures/WorkshopNotFoundFailure';
import { WorkshopQuestionFailure } from '../../models/workshop/failures/WorkshopQuestionFailure';
import {
  DRAFT_FILES,
  type Workshop,
  workshopDecision,
  workshopPersona,
  workshopTitle,
} from '../../models/workshop/Workshop';
import type { AgentRuntime, AgentSession, ConnectionFailure } from '../../ports/AgentRuntime';
import type { OfficeEvents } from '../../ports/OfficeEvents';
import type { Repository } from '../../ports/Repository';
import type { Clock, IdGenerator } from '../../ports/System';
import type { WorkshopFolders } from '../../ports/WorkshopFolders';
import { type SessionContext, SessionContexts } from '../compaction/SessionContexts';
import { noticeForStopReason } from '../tasks/TaskPrompts';
import type { SettingsProvider } from '../tasks/TaskRunner';
import type { TranscriptBook } from '../transcripts/TranscriptBook';

/** Where workshops read what they change and save what they wrote: the office library and its guard rails. */
export type WorkshopLibrary = {
  /** The file of the agent type or skill a workshop changes. */
  read(kind: WorkshopKind, targetId: string): Promise<Result<string, Failure>>;
  /** Saves a draft: the thing it changes, or a new one on the floor (every floor without one). */
  save(kind: WorkshopKind, text: string, targetId?: string, floorId?: string): Promise<Result<{ id: string }, Failure>>;
};

/** What a workshop shows: whether its agent is answering, and the question it waits on the user for, if any. */
export type WorkshopState = Workshop &
  SessionContext & { readonly working: boolean; readonly question?: PermissionRequest };

type Pending = { readonly question: PermissionRequest; readonly resolve: (decision: PermissionDecision) => void };

export type WorkshopStartOptions = { readonly floorId?: string; readonly targetId?: string };

type StartFailure = InvalidChatMessageFailure | HarnessNotFoundFailure | StorageFailure | ConnectionFailure | Failure;

/**
 * The workshops: conversations in which the office's harness writes an agent type, a skill or a guard rail with the user,
 * in a scratch folder of each. Its agent may read and search, and write only in its folder. After each turn the office
 * reads the draft; Save puts it in the library (checked like any edit) and ends the workshop; Close deletes it.
 */
export class Workshops {
  private readonly workshops = new Map<string, Workshop>();
  private readonly sessions = new Map<string, AgentSession>();
  private readonly working = new Set<string>();
  private readonly contexts = new SessionContexts();
  private readonly questions = new Map<string, Pending>();

  constructor(
    private readonly folders: WorkshopFolders,
    private readonly library: WorkshopLibrary,
    private readonly harnesses: Repository<Harness>,
    private readonly runtime: AgentRuntime,
    private readonly settings: SettingsProvider,
    private readonly book: TranscriptBook,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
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
    if (!this.workshops.has(workshopId)) return Promise.resolve(Fail(new WorkshopNotFoundFailure(workshopId)));
    return this.book.read(workshopId);
  }

  /** A new workshop, which starts with the user's first message; one whose agent cannot start leaves nothing behind. */
  async start(
    kind: WorkshopKind,
    raw: string,
    options: WorkshopStartOptions = {},
  ): Promise<Result<Workshop, StartFailure>> {
    const [text, invalid] = chatText(raw);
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
    const id = this.ids.newId();
    const [folder, folderFailure] = await this.folders.create(id);
    if (folderFailure) return Fail(folderFailure);
    if (base !== undefined) {
      const [, writeFailure] = await this.folders.write(folder, DRAFT_FILES[kind], base);
      if (writeFailure) return this.abandoned(folder, writeFailure);
    }
    const [session, failure] = await this.runtime.openSession({
      harness,
      cwd: folder,
      instructions: workshopPersona(kind, base),
      listener: {
        onActivity: (activity) => {
          if (activity.type === 'message' || activity.type === 'tool' || activity.type === 'notice') {
            this.book.record(id, activity);
          }
          // Before the workshop is kept its agent says nothing of its context; after it closed, what it says is moot.
          if (!this.workshops.has(id)) return;
          if (activity.type === 'compaction') this.book.record(id, activity);
          if (this.contexts.apply(id, activity)) this.events.publish({ type: 'office.changed' });
        },
        onPermission: async (request) =>
          request.question ? this.asked(id, request) : workshopDecision(request, folder),
      },
    });
    if (failure) return this.abandoned(folder, failure);
    const workshop: Workshop = {
      id,
      kind,
      title: workshopTitle(kind, base, chatTitleFrom(text)),
      folder,
      startedAt: this.clock.now(),
      ...(options.floorId ? { floorId: options.floorId } : {}),
      ...(options.targetId ? { targetId: options.targetId } : {}),
      ...(base !== undefined ? { base, draft: base } : {}),
    };
    this.workshops.set(id, workshop);
    this.sessions.set(id, session);
    void this.turn(workshop, session, text);
    return Ok(workshop);
  }

  /** Another message for the workshop's agent; refused while it still answers. */
  async send(
    workshopId: string,
    raw: string,
  ): Promise<Result<void, InvalidChatMessageFailure | WorkshopNotFoundFailure | WorkshopBusyFailure>> {
    const [text, invalid] = chatText(raw);
    if (invalid) return Fail(invalid);
    const workshop = this.workshops.get(workshopId);
    if (!workshop) return Fail(new WorkshopNotFoundFailure(workshopId));
    if (this.working.has(workshopId)) return Fail(new WorkshopBusyFailure(workshopId));
    void this.turn(workshop, this.sessions.get(workshopId)!, text);
    return Ok(undefined);
  }

  /** The user's pick for the question the workshop's agent asked. */
  answer(workshopId: string, optionId: string): Result<void, WorkshopNotFoundFailure | WorkshopQuestionFailure> {
    if (!this.workshops.has(workshopId)) return Fail(new WorkshopNotFoundFailure(workshopId));
    const pending = this.questions.get(workshopId);
    if (!pending?.question.options.some((option) => option.id === optionId)) {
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

  /** Saves the draft in the library and ends the workshop; a draft the library refuses keeps it open. */
  async save(
    workshopId: string,
  ): Promise<Result<{ id: string }, WorkshopNotFoundFailure | WorkshopDraftFailure | Failure>> {
    const workshop = this.workshops.get(workshopId);
    if (!workshop) return Fail(new WorkshopNotFoundFailure(workshopId));
    if (!workshop.draft?.trim()) return Fail(new WorkshopDraftFailure('Nothing is written yet.'));
    const [saved, failure] = await this.library.save(
      workshop.kind,
      workshop.draft,
      workshop.targetId,
      workshop.floorId,
    );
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

  private async turn(workshop: Workshop, session: AgentSession, text: string): Promise<void> {
    this.working.add(workshop.id);
    this.book.add(workshop.id, { kind: 'user', text });
    this.events.publish({ type: 'office.changed' });
    const [end, failure] = await session.prompt([{ type: 'text', text }]);
    this.working.delete(workshop.id);
    if (!this.workshops.has(workshop.id)) return;
    if (failure) {
      this.book.record(workshop.id, { type: 'notice', severity: 'error', text: failure.message });
    } else {
      const notice = noticeForStopReason(end.stopReason);
      if (notice) this.book.record(workshop.id, { type: 'notice', severity: 'warning', text: notice });
    }
    const draft = await this.folders.read(workshop.folder, DRAFT_FILES[workshop.kind]);
    const now = this.workshops.get(workshop.id);
    if (!now) return;
    this.workshops.set(workshop.id, {
      ...now,
      title: workshopTitle(now.kind, draft, now.title),
      ...(draft !== undefined ? { draft } : {}),
    });
    this.events.publish({ type: 'office.changed' });
  }

  /** Holds the agent's question until the user picks an answer, or the workshop stops or ends. */
  private asked(workshopId: string, request: Omit<PermissionRequest, 'requestedAt'>): Promise<PermissionDecision> {
    this.answered(workshopId, { outcome: 'cancelled' });
    return new Promise((resolve) => {
      this.questions.set(workshopId, { question: { ...request, requestedAt: this.clock.now() }, resolve });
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

  private async abandoned<F extends Failure>(folder: string, failure: F): Promise<Result<never, F>> {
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
    this.book.remove(workshopId);
    this.events.publish({ type: 'office.changed' });
  }
}
