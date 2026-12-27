import type { CommandInput, CommandName } from '@cubo/contract/contract/Commands';
import {
  type FileChangeView,
  type FileContentView,
  type FileDiffView,
  type FoundFilesView,
  fileChangeSchema,
  fileContentSchema,
  fileDiffSchema,
  foundFilesSchema,
  type ListingView,
  listingSchema,
  type TaskArtifactsView,
  taskArtifactsSchema,
  type WorkspaceView,
  workspaceSchema,
} from '@cubo/contract/contract/Files';
import type { FolderListing } from '@cubo/contract/contract/Folders';
import type {
  ScriptText,
  StaffingCheckView,
  TaskStartView,
  TerminalHistoryView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { SlotsView, UsageQuery, UsageReportView } from '@cubo/contract/contract/Usage';
import { CONSOLE_KEY_HEADER, CONSOLE_KEY_REQUIRED } from '@cubo/contract/kernel/ConsoleKey';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Fail, Failure, HttpSafeClient, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import { OfficeFailure } from '../../domain/models/OfficeFailure';
import type { PairingOutcome } from '../../domain/models/PairingOutcome';
import type { EventHandlers, FileAddress, OfficeClient } from '../../domain/ports/OfficeClient';
import type { ConsoleSession } from '../console-session/ConsoleSession';
import type { ResponseSchemas } from '../response-schemas/ResponseSchemas';
import type { ServerEventStream } from '../server-event-stream/ServerEventStream';

class ServerReplyFailure extends Failure {
  constructor(
    public readonly error: unknown,
    public readonly metadata?: unknown,
  ) {
    super();
  }
}

type HttpFailure = Failure & { readonly error?: unknown };

/** What the office answers when asked for the token raw files carry in their address. */
const RAW_TOKEN_REPLY = z.object({ token: z.string().min(1) });

/** The office's HTTP API and event socket, with the key this page was opened with. */
export class HttpOfficeClient extends HttpSafeClient implements OfficeClient {
  private readonly rawTokens = new Map<string, Promise<Result<string, OfficeFailure>>>();

  constructor(
    private readonly origin: string,
    private readonly session: ConsoleSession,
    private readonly stream: ServerEventStream,
    private readonly schemas: ResponseSchemas,
  ) {
    super(origin);
  }

  pair(): Promise<PairingOutcome> {
    return this.session.start();
  }

  holdsKey(): Promise<boolean | undefined> {
    return this.session.holdsKey();
  }

  onKeyGiven(listener: () => void): () => void {
    return this.session.onKey((held) => held && listener());
  }

  protected async getHeaders(): Promise<Set<[string, string]>> {
    const headers = new Set<[string, string]>([
      ['Authorization', `Bearer ${this.token()}`],
      ['Content-Type', 'application/json'],
    ]);
    // What commands that need the paired console will check; the office ignores it for every other request.
    const key = this.session.key();
    if (key) headers.add([CONSOLE_KEY_HEADER, key]);
    return headers;
  }

  async command<N extends CommandName>(
    name: N,
    input: CommandInput<N>,
  ): Promise<Result<unknown, OfficeFailure>> {
    const [reply, failure] = await this.request(
      `/api/commands/${name}`,
      this.schemas.commandResult,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    if (failure) return Fail(this.keyRefused(failure));
    return reply.ok ? Ok(reply.value) : Fail(new OfficeFailure(reply.failure));
  }

  approveEventProposal(
    proposalId: string,
    types: readonly string[],
  ): Promise<Result<void, OfficeFailure>> {
    return this.decideEventProposal(proposalId, 'approve', { types });
  }

  declineEventProposal(proposalId: string): Promise<Result<void, OfficeFailure>> {
    return this.decideEventProposal(proposalId, 'decline', {});
  }

  private async decideEventProposal(
    proposalId: string,
    decision: 'approve' | 'decline',
    body: object,
  ): Promise<Result<void, OfficeFailure>> {
    const [, failure] = await this.request(
      `/api/event-trigger-proposals/${encodeURIComponent(proposalId)}/${decision}`,
      this.schemas.done,
      { method: 'POST', body: JSON.stringify(body) },
    );
    return failure ? Fail(this.keyRefused(failure)) : Ok(undefined);
  }

  startTask(input: CommandInput<'tasks.create'>): Promise<Result<TaskStartView, OfficeFailure>> {
    return this.typedCommand('tasks.create', input, this.schemas.taskStart);
  }

  checkStaffing(
    input: CommandInput<'tasks.check'>,
  ): Promise<Result<StaffingCheckView, OfficeFailure>> {
    return this.typedCommand('tasks.check', input, this.schemas.staffingCheck);
  }

  transcript(taskId: string): Promise<Result<readonly TranscriptEntry[], OfficeFailure>> {
    return this.request(
      `/api/tasks/${encodeURIComponent(taskId)}/transcript`,
      this.schemas.transcript,
    );
  }

  folders(path?: string): Promise<Result<FolderListing, OfficeFailure>> {
    const query = path === undefined ? '' : `?path=${encodeURIComponent(path)}`;
    return this.request(`/api/folders${query}`, this.schemas.folderListing);
  }

  createFolder(path: string, name: string): Promise<Result<FolderListing, OfficeFailure>> {
    return this.request('/api/folders', this.schemas.folderListing, {
      method: 'POST',
      body: JSON.stringify({ path, name }),
    });
  }

  workspaces(floorId: string): Promise<Result<readonly WorkspaceView[], OfficeFailure>> {
    return this.request(
      `/api/floors/${encodeURIComponent(floorId)}/workspaces`,
      z.array(workspaceSchema),
    );
  }

  findFiles(floorId: string, query: string): Promise<Result<FoundFilesView, OfficeFailure>> {
    const search = new URLSearchParams({ q: query });
    return this.request(
      `/api/floors/${encodeURIComponent(floorId)}/find?${search}`,
      foundFilesSchema,
    );
  }

  listFiles(file: FileAddress): Promise<Result<ListingView, OfficeFailure>> {
    return this.request(this.workspacePath(file, 'list'), listingSchema);
  }

  readFile(file: FileAddress): Promise<Result<FileContentView, OfficeFailure>> {
    return this.request(this.workspacePath(file, 'read'), fileContentSchema);
  }

  fileChanges(
    workspace: Omit<FileAddress, 'path'>,
  ): Promise<Result<readonly FileChangeView[], OfficeFailure>> {
    return this.request(
      this.workspacePath({ ...workspace, path: '' }, 'changes'),
      z.array(fileChangeSchema),
    );
  }

  fileDiff(file: FileAddress): Promise<Result<FileDiffView, OfficeFailure>> {
    return this.request(this.workspacePath(file, 'diff'), fileDiffSchema);
  }

  taskFiles(taskId: string): Promise<Result<TaskArtifactsView, OfficeFailure>> {
    return this.request(`/api/tasks/${encodeURIComponent(taskId)}/files`, taskArtifactsSchema);
  }

  taskDiff(taskId: string, path: string): Promise<Result<FileDiffView, OfficeFailure>> {
    return this.request(
      `/api/tasks/${encodeURIComponent(taskId)}/diff?path=${encodeURIComponent(path)}`,
      fileDiffSchema,
    );
  }

  terminalHistory(tabId: string): Promise<Result<TerminalHistoryView, OfficeFailure>> {
    return this.request(
      `/api/terminals/${encodeURIComponent(tabId)}/history`,
      this.schemas.terminalHistory,
    );
  }

  scriptText(scriptId: string): Promise<Result<ScriptText, OfficeFailure>> {
    return this.request(
      `/api/scripts/${encodeURIComponent(scriptId)}/text`,
      this.schemas.scriptText,
    );
  }

  usage({
    period,
    by,
    floorId,
    harnessId,
    modelId,
  }: UsageQuery): Promise<Result<UsageReportView, OfficeFailure>> {
    const query = new URLSearchParams({
      period,
      ...(by ? { by } : {}),
      ...(floorId ? { floorId } : {}),
      ...(harnessId ? { harnessId } : {}),
      ...(modelId ? { modelId } : {}),
    });
    return this.request(`/api/usage?${query.toString()}`, this.schemas.usageReport);
  }

  slots(): Promise<Result<SlotsView, OfficeFailure>> {
    return this.request('/api/slots', this.schemas.slots);
  }

  async rawUrl({
    floorId,
    workspaceId,
    path,
  }: FileAddress): Promise<Result<string, OfficeFailure>> {
    const [token, failure] = await this.rawFileToken(floorId, workspaceId);
    if (failure) return Fail(failure);
    const segments = path.split('/').map(encodeURIComponent).join('/');
    return Ok(
      `${this.origin}/api/raw/${encodeURIComponent(token)}/${encodeURIComponent(floorId)}/${encodeURIComponent(workspaceId)}/${segments}`,
    );
  }

  events(handlers: EventHandlers): () => void {
    return this.stream.open(this.session.eventsUrl(this.token()), {
      onEvent: (event) => handlers.onEvent(event),
      onStatus: (status) => {
        // The office makes a new raw file token at each start: what was kept before it went away is no longer one.
        if (status === 'offline') this.rawTokens.clear();
        handlers.onStatus(status);
      },
    });
  }

  /** The token raw files of one workspace carry in their address: asked once for each, and again after a failure or after the office was away. */
  private rawFileToken(
    floorId: string,
    workspaceId: string,
  ): Promise<Result<string, OfficeFailure>> {
    const key = JSON.stringify([floorId, workspaceId]);
    const kept = this.rawTokens.get(key);
    if (kept) return kept;
    const query = new URLSearchParams({ floorId, workspaceId });
    const asked: Promise<Result<string, OfficeFailure>> = this.request(
      `/api/raw-token?${query.toString()}`,
      RAW_TOKEN_REPLY,
    ).then(([reply, failure]): Result<string, OfficeFailure> => {
      if (!failure) return Ok(reply.token);
      this.rawTokens.delete(key);
      return Fail(failure);
    });
    this.rawTokens.set(key, asked);
    return asked;
  }

  private async typedCommand<N extends CommandName, T>(
    name: N,
    input: CommandInput<N>,
    schema: z.ZodType<T>,
  ): Promise<Result<T, OfficeFailure>> {
    const [value, failure] = await this.command(name, input);
    if (failure) return Fail(failure);
    const parsed = schema.safeParse(value);
    return parsed.success
      ? Ok(parsed.data)
      : Fail(new OfficeFailure({ name: 'InvalidReplyFailure' }));
  }

  private async request<T>(
    path: string,
    schema: z.ZodType<T>,
    options?: RequestInit,
  ): Promise<Result<T, OfficeFailure>> {
    const [value, failure] = await this.fetch(path, schema, ServerReplyFailure, options);
    return failure ? Fail(this.officeFailureFrom(failure)) : Ok(value);
  }

  /** The office refuses a command it needs the paired console for: the key this tab held is no longer one it knows. */
  private keyRefused(failure: OfficeFailure): OfficeFailure {
    if (failure.view.name === CONSOLE_KEY_REQUIRED) this.session.forgetKey();
    return failure;
  }

  private token(): string {
    return this.session.token() ?? '';
  }

  private workspacePath({ floorId, workspaceId, path }: FileAddress, action: string): string {
    const query = path ? `?path=${encodeURIComponent(path)}` : '';
    return `/api/floors/${encodeURIComponent(floorId)}/workspaces/${encodeURIComponent(workspaceId)}/${action}${query}`;
  }

  private officeFailureFrom(failure: HttpFailure): OfficeFailure {
    const described = this.schemas.failureViewIn(failure.error);
    if (described) return new OfficeFailure(described);
    const message = failure.error instanceof Error ? failure.error.message : undefined;
    return new OfficeFailure({ name: failure.name, ...(message ? { message } : {}) });
  }
}
