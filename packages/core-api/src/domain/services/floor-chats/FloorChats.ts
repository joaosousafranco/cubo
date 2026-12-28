import type { CompactionRecord } from '@cubo/contract/kernel/Compaction';
import type { TurnTokens } from '@cubo/contract/kernel/Tokens';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { Injectable } from '@nestjs/common';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { AgentTypesRepository } from '../../../repositories/agent-types-repository/AgentTypesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorChatsRepository } from '../../../repositories/floor-chats-repository/FloorChatsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorsRepository } from '../../../repositories/floors-repository/FloorsRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessesRepository } from '../../../repositories/harnesses-repository/HarnessesRepository';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { StaffRepository } from '../../../repositories/staff-repository/StaffRepository';
import type { FloorChat } from '../../models/FloorChat';
import { FloorChatBusyFailure } from '../../models/FloorChatBusyFailure';
import { FloorChatNotFoundFailure } from '../../models/FloorChatNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorChatPersona } from '../../models/FloorChatPersona';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { FloorChatText } from '../../models/FloorChatText';
import { FloorNotFoundFailure } from '../../models/FloorNotFoundFailure';
import { HarnessNotFoundFailure } from '../../models/HarnessNotFoundFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { HarnessRules } from '../../models/HarnessRules';
import type { InvalidChatMessageFailure } from '../../models/InvalidChatMessageFailure';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { PermissionPolicy } from '../../models/PermissionPolicy';
import type { StorageFailure } from '../../models/StorageFailure';
import type { UsageRun } from '../../models/UsageEntry';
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
import { ChatTranscriptBook } from '../chat-transcript-book/ChatTranscriptBook';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { ChatContexts } from '../session-contexts/ChatContexts';
import type { SessionContext } from '../session-contexts/SessionContexts';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { SettingsService } from '../settings-service/SettingsService';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskJournal } from '../task-journal/TaskJournal';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { TaskPrompts } from '../task-prompts/TaskPrompts';
import { STEER_PREFIX } from '../task-runner/TaskRunner';
// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference
import { UsageLedger } from '../usage-ledger/UsageLedger';

/** A floor keeps at most this many chats' agents open; opening one more closes the one used longest ago. */
export const MAX_OPEN_CHATS_PER_FLOOR = 3;

export type FloorChatState = FloorChat & SessionContext & { readonly working: boolean };

type OpenFailure =
  FloorNotFoundFailure | HarnessNotFoundFailure | StorageFailure | ConnectionFailure;

export type ChatStartFailure = InvalidChatMessageFailure | OpenFailure;

export type ChatSendFailure =
  InvalidChatMessageFailure | FloorChatNotFoundFailure | FloorChatBusyFailure | OpenFailure;

type Engine = { readonly floorId: string; readonly session: AgentSession };

/**
 * Each floor's chats: read-only brainstorming about the floor, without a task. A chat's agent works in the floor's folder,
 * in its harness's plan mode, with every request that could change something refused, and is told what the office knows
 * of the floor when it opens. The office keeps what was said; an agent closed to make room opens again, resuming its
 * session, with the next message.
 */
@Injectable()
export class FloorChats {
  private readonly chats = new Map<string, FloorChat>();
  /** The open agents, the one used longest ago first. */
  private readonly engines = new Map<string, Engine>();
  private readonly working = new Set<string>();
  /** What the user added while a chat answered: it goes once the answer it cut short ends. */
  private readonly steers = new Map<string, string>();
  /** Agents that already answered once: their later turns could read the prompt cache. */
  private readonly warm = new WeakSet<AgentSession>();
  private readonly harnessOf = new WeakMap<AgentSession, string>();
  /** The agent type of the person a session answers as, so a chat's tokens count for that type too. */
  private readonly answeringAs = new WeakMap<AgentSession, string>();

  constructor(
    private readonly repository: FloorChatsRepository,
    private readonly floors: FloorsRepository,
    private readonly staff: StaffRepository,
    private readonly agentTypes: AgentTypesRepository,
    private readonly harnesses: HarnessesRepository,
    private readonly tasks: TaskJournal,
    private readonly book: ChatTranscriptBook,
    private readonly runtime: AgentRuntime,
    private readonly settings: SettingsService,
    private readonly events: OfficeEvents,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly usage: UsageLedger,
    private readonly prompts: TaskPrompts,
    private readonly floorChatText: FloorChatText,
    private readonly floorChatPersona: FloorChatPersona,
    private readonly permissionPolicy: PermissionPolicy,
    private readonly harnessRules: HarnessRules,
    private readonly contexts: ChatContexts,
  ) {}

  async load(): Promise<Result<void, StorageFailure>> {
    const [chats, failure] = await this.repository.list();
    if (failure) return Fail(failure);
    for (const chat of chats) this.chats.set(chat.id, chat);
    return Ok(undefined);
  }

  /** The chats, newest first; only a floor's when it is named. */
  list(floorId?: string): readonly FloorChatState[] {
    return [...this.chats.values()]
      .filter((chat) => !floorId || chat.floorId === floorId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      .map((chat) => ({
        ...chat,
        ...this.contexts.of(chat.id),
        working: this.working.has(chat.id),
      }));
  }

  /** Marks the conversation: the message that follows did not come from the paired console. */
  markNotFromConsole(chatId: string): void {
    const chat = this.chats.get(chatId);
    if (chat) this.book.add(chat.floorId, chatId, { kind: 'unpaired' });
  }

  transcript(
    chatId: string,
  ): Promise<Result<readonly TranscriptEntry[], FloorChatNotFoundFailure | StorageFailure>> {
    const chat = this.chats.get(chatId);
    if (!chat) return Promise.resolve(Fail(new FloorChatNotFoundFailure(chatId)));
    return this.book.read(chat.floorId, chatId);
  }

  /** A new chat about the floor, which starts with its first message; one whose agent cannot open leaves nothing behind. */
  async start(
    floorId: string,
    raw: string,
    staffId?: string,
  ): Promise<Result<FloorChat, ChatStartFailure>> {
    const [text, invalid] = this.floorChatText.chatText(raw);
    if (invalid) return Fail(invalid);
    const now = this.clock.now();
    const chat: FloorChat = {
      id: this.ids.newId('chat'),
      floorId,
      title: this.floorChatText.chatTitleFrom(text),
      ...(staffId ? { staffId } : {}),
      startedAt: now,
      updatedAt: now,
    };
    const [session, failure] = await this.open(chat);
    if (failure) return Fail(failure);
    this.chats.set(chat.id, chat);
    void this.repository.save(chat);
    this.keep(chat, session);
    void this.turn(chat.floorId, chat.id, session, text);
    return Ok(this.chats.get(chat.id)!);
  }

  /**
   * Another message; the chat's agent opens again first when it was closed. Sent while it answers, it steers: ACP has no
   * way to add to a running turn, so the answer ends and a new turn starts with it.
   */
  async send(chatId: string, raw: string): Promise<Result<void, ChatSendFailure>> {
    const [text, invalid] = this.floorChatText.chatText(raw);
    if (invalid) return Fail(invalid);
    const chat = this.chats.get(chatId);
    if (!chat) return Fail(new FloorChatNotFoundFailure(chatId));
    if (this.working.has(chatId)) {
      if (this.steers.has(chatId)) return Fail(new FloorChatBusyFailure(chatId));
      this.steers.set(chatId, text);
      await this.engines.get(chatId)?.session.cancel();
      return Ok(undefined);
    }
    const [session, failure] = await this.engineFor(chat);
    if (failure) return Fail(failure);
    void this.turn(chat.floorId, chatId, session, text);
    return Ok(undefined);
  }

  /** Stops the answer being written; the chat waits for the next message. */
  async stop(chatId: string): Promise<Result<void, FloorChatNotFoundFailure>> {
    if (!this.chats.has(chatId)) return Fail(new FloorChatNotFoundFailure(chatId));
    if (this.working.has(chatId)) await this.engines.get(chatId)?.session.cancel();
    return Ok(undefined);
  }

  /** Deletes a chat: its agent closes and what was said goes with it. */
  async delete(chatId: string): Promise<Result<void, FloorChatNotFoundFailure>> {
    const chat = this.chats.get(chatId);
    if (!chat) return Fail(new FloorChatNotFoundFailure(chatId));
    await this.removed(chatId, chat.floorId);
    this.events.publish({ type: 'office.changed' });
    return Ok(undefined);
  }

  /** A floor that closes takes its chats with it. */
  async closeFloor(floorId: string): Promise<void> {
    for (const chat of this.list(floorId)) await this.removed(chat.id, chat.floorId);
    this.events.publish({ type: 'office.changed' });
  }

  async shutdown(): Promise<void> {
    const engines = [...this.engines.values()];
    this.engines.clear();
    for (const { session } of engines) await session.close();
  }

  private async engineFor(
    chat: FloorChat,
  ): Promise<Result<AgentSession, OpenFailure | FloorChatNotFoundFailure>> {
    const open = this.engines.get(chat.id);
    if (open) {
      this.keep(chat, open.session);
      return Ok(open.session);
    }
    const [session, failure] = await this.open(chat);
    if (failure) return Fail(failure);
    // A chat deleted while its agent opened has nothing to keep: the agent closes, and nothing is written.
    if (!this.chats.has(chat.id)) {
      await session.close();
      return Fail(new FloorChatNotFoundFailure(chat.id));
    }
    if (chat.sessionId && !session.resumed) {
      this.book.record(chat.floorId, chat.id, {
        type: 'notice',
        severity: 'warning',
        text: 'office:chat-not-resumed',
      });
    }
    if (!session.resumed) this.contexts.startedOver(chat.id);
    this.keep(chat, session);
    return Ok(session);
  }

  private async open(chat: FloorChat): Promise<Result<AgentSession, OpenFailure>> {
    const [floor, floorFailure] = await this.floors.get(chat.floorId);
    if (floorFailure) return Fail(floorFailure);
    if (!floor) return Fail(new FloorNotFoundFailure(chat.floorId));
    const [people, staffFailure] = await this.staff.list();
    if (staffFailure) return Fail(staffFailure);
    const [types, typesFailure] = await this.agentTypes.list();
    if (typesFailure) return Fail(typesFailure);
    // Asking someone runs on their own harness; a person who left leaves a chat about the floor.
    const person = people.find(
      (member) => member.id === chat.staffId && member.floorId === floor.id,
    );
    const harnessId =
      types.find((type) => type.id === person?.agentTypeId)?.harnessId ??
      this.settings.current().officeHarnessId;
    const [harness, harnessFailure] = await this.harnesses.get(harnessId);
    if (harnessFailure) return Fail(harnessFailure);
    if (!harness) return Fail(new HarnessNotFoundFailure(harnessId));
    const [session, failure] = await this.runtime.openSession({
      harness,
      cwd: floor.path,
      instructions: this.floorChatPersona.floorChatPersona({
        floor,
        people: people.filter((person) => person.floorId === floor.id),
        agentTypes: types,
        tasks: this.tasks.all().filter((task) => task.floorId === floor.id),
        ...(person ? { person } : {}),
      }),
      listener: {
        onActivity: (activity) => {
          if (
            activity.type === 'message' ||
            activity.type === 'tool' ||
            activity.type === 'notice'
          ) {
            this.book.record(chat.floorId, chat.id, activity);
          }
          // Before the chat is kept its agent says nothing of its context; a deleted chat's agent may still report.
          if (!this.chats.has(chat.id)) return;
          if (activity.type === 'compaction') {
            this.book.record(chat.floorId, chat.id, activity);
            this.compacted(chat.id, activity.record);
          }
          if (this.contexts.apply(chat.id, activity))
            this.events.publish({ type: 'office.changed' });
        },
        onReach: REACH_UNHEEDED,
        onPermission: async (request) => this.permissionPolicy.readOnlyDecision(request),
      },
      ...(chat.sessionId ? { resumeSessionId: chat.sessionId } : {}),
    });
    if (failure) return Fail(failure);
    this.harnessOf.set(session, harness.id);
    if (person) this.answeringAs.set(session, person.agentTypeId);
    const plan = this.harnessRules.resolveModeId(harness, 'plan', session.controls.modes);
    if (plan && plan !== session.controls.currentModeId) await session.setMode(plan);
    return Ok(session);
  }

  /** The chat's agent, used now: the floor's agent used longest ago closes when the floor has too many open. */
  private keep(chat: FloorChat, session: AgentSession): void {
    this.engines.delete(chat.id);
    this.engines.set(chat.id, { floorId: chat.floorId, session });
    if (chat.sessionId !== session.id) this.changed(chat.id, { sessionId: session.id });
    const idle = [...this.engines]
      .filter(
        ([id, engine]) =>
          engine.floorId === chat.floorId && id !== chat.id && !this.working.has(id),
      )
      .map(([id]) => id);
    const open = [...this.engines.values()].filter(
      (engine) => engine.floorId === chat.floorId,
    ).length;
    for (const id of idle.slice(0, Math.max(0, open - MAX_OPEN_CHATS_PER_FLOOR)))
      void this.release(id);
  }

  private async turn(
    floorId: string,
    chatId: string,
    session: AgentSession,
    text: string,
    prompt = text,
  ): Promise<void> {
    this.working.add(chatId);
    this.book.add(floorId, chatId, { kind: 'user', text });
    this.changed(chatId, { updatedAt: this.clock.now() });
    const [end, failure] = await session.prompt([{ type: 'text', text: prompt }]);
    this.working.delete(chatId);
    if (!failure && end.tokens) this.counted(chatId, session, end.tokens);
    const steer = this.steers.get(chatId);
    this.steers.delete(chatId);
    if (!this.chats.has(chatId)) return;
    if (steer !== undefined && !failure) {
      await this.turn(floorId, chatId, session, steer, `${STEER_PREFIX} ${steer}`);
      return;
    }
    if (failure) {
      this.book.record(floorId, chatId, {
        type: 'notice',
        severity: 'error',
        text: failure.message,
      });
      await this.release(chatId);
    } else if (end.stopReason === 'cancelled') {
      this.book.record(floorId, chatId, {
        type: 'notice',
        severity: 'info',
        text: 'office:chat-stopped',
      });
    } else {
      const notice = this.prompts.noticeForStopReason(end.stopReason);
      if (notice)
        this.book.record(floorId, chatId, {
          type: 'notice',
          severity: 'warning',
          text: notice,
        });
    }
    this.changed(chatId, { updatedAt: this.clock.now() });
  }

  /** A chat's turn in the ledger; a chat deleted while it answered is left out. */
  private counted(chatId: string, session: AgentSession, tokens: TurnTokens): void {
    const chat = this.chats.get(chatId);
    if (!chat) return;
    this.usage.record({
      floorId: chat.floorId,
      subject: {
        kind: 'chat',
        id: chat.id,
        title: chat.title,
        ...(chat.staffId ? { staffId: chat.staffId } : {}),
        ...(this.answeringAs.has(session) ? { agentTypeId: this.answeringAs.get(session) } : {}),
      },
      tokens,
      warm: this.warm.has(session),
      run: this.runOf(session),
    });
    this.warm.add(session);
  }

  /** The harness and model the session is on now, with the model's name when its harness gave one. */
  private runOf(session: AgentSession): UsageRun {
    const harnessId = this.harnessOf.get(session)!;
    const { currentModelId, models } = session.controls;
    if (!currentModelId) return { harnessId };
    const name = models.find((model) => model.id === currentModelId)?.name;
    return { harnessId, modelId: currentModelId, ...(name ? { modelName: name } : {}) };
  }

  /** A compaction of the chat's context, in the ledger under the chat. */
  private compacted(chatId: string, record: CompactionRecord): void {
    const chat = this.chats.get(chatId)!;
    this.usage.recordCompaction({
      floorId: chat.floorId,
      subject: {
        kind: 'chat',
        id: chat.id,
        title: chat.title,
        ...(chat.staffId ? { staffId: chat.staffId } : {}),
      },
      record,
    });
  }

  private changed(
    chatId: string,
    change: Partial<Pick<FloorChat, 'sessionId' | 'updatedAt'>>,
  ): void {
    // Only a chat the office still has changes: a turn whose chat was deleted ends before it gets here.
    const next = { ...this.chats.get(chatId)!, ...change };
    this.chats.set(chatId, next);
    void this.repository.save(next);
    this.events.publish({ type: 'office.changed' });
  }

  private async release(chatId: string): Promise<void> {
    const engine = this.engines.get(chatId);
    this.engines.delete(chatId);
    this.contexts.closed(chatId);
    await engine?.session.close();
  }

  private async removed(chatId: string, floorId: string): Promise<void> {
    this.chats.delete(chatId);
    this.working.delete(chatId);
    this.steers.delete(chatId);
    await this.release(chatId);
    this.contexts.remove(chatId);
    this.book.remove(floorId, chatId);
    void this.repository.remove(chatId);
  }
}
