import { Fail, Failure, HttpSafeClient, Ok, type Result } from '@jsfsi-core/ts-crossplatform';
import { z } from 'zod';

import type { CommandInput, CommandName } from '#shared/contract/Commands';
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
} from '#shared/contract/Files';
import type { FolderListing } from '#shared/contract/Folders';
import type { StaffingCheckView, TaskStartView, TerminalHistoryView } from '#shared/contract/OfficeSnapshot';
import type { SlotsView, UsageQuery, UsageReportView } from '#shared/contract/Usage';
import type { TranscriptEntry } from '#shared/kernel/Transcript';

import { OfficeFailure } from '../domain/models/OfficeFailure';
import type { EventHandlers, FileAddress, OfficeClient } from '../domain/ports/OfficeClient';
import {
  commandResultSchema,
  failureViewIn,
  folderListingSchema,
  slotsSchema,
  staffingCheckSchema,
  taskStartSchema,
  terminalHistorySchema,
  transcriptSchema,
  usageReportSchema,
} from './ResponseSchemas';
import type { ServerEventStream } from './ServerEventStream';

class ServerReplyFailure extends Failure {
  constructor(
    public readonly error: unknown,
    public readonly metadata?: unknown,
  ) {
    super();
  }
}

type HttpFailure = Failure & { readonly error?: unknown };

export class HttpOfficeClient extends HttpSafeClient implements OfficeClient {
  constructor(
    private readonly origin: string,
    private readonly token: string,
    private readonly stream: ServerEventStream,
  ) {
    super(origin);
  }

  protected async getHeaders(): Promise<Set<[string, string]>> {
    return new Set([
      ['Authorization', `Bearer ${this.token}`],
      ['Content-Type', 'application/json'],
    ]);
  }

  async command<N extends CommandName>(name: N, input: CommandInput<N>): Promise<Result<unknown, OfficeFailure>> {
    const [reply, failure] = await this.request(`/api/commands/${name}`, commandResultSchema, {
      method: 'POST',
      body: JSON.stringify(input),
    });
    if (failure) return Fail(failure);
    return reply.ok ? Ok(reply.value) : Fail(new OfficeFailure(reply.failure));
  }

  startTask(input: CommandInput<'tasks.create'>): Promise<Result<TaskStartView, OfficeFailure>> {
    return this.typedCommand('tasks.create', input, taskStartSchema);
  }

  checkStaffing(input: CommandInput<'tasks.check'>): Promise<Result<StaffingCheckView, OfficeFailure>> {
    return this.typedCommand('tasks.check', input, staffingCheckSchema);
  }

  transcript(taskId: string): Promise<Result<readonly TranscriptEntry[], OfficeFailure>> {
    return this.request(`/api/tasks/${encodeURIComponent(taskId)}/transcript`, transcriptSchema);
  }

  folders(path?: string): Promise<Result<FolderListing, OfficeFailure>> {
    const query = path === undefined ? '' : `?path=${encodeURIComponent(path)}`;
    return this.request(`/api/folders${query}`, folderListingSchema);
  }

  createFolder(path: string, name: string): Promise<Result<FolderListing, OfficeFailure>> {
    return this.request('/api/folders', folderListingSchema, { method: 'POST', body: JSON.stringify({ path, name }) });
  }

  workspaces(floorId: string): Promise<Result<readonly WorkspaceView[], OfficeFailure>> {
    return this.request(`/api/floors/${encodeURIComponent(floorId)}/workspaces`, z.array(workspaceSchema));
  }

  findFiles(floorId: string, query: string): Promise<Result<FoundFilesView, OfficeFailure>> {
    const search = new URLSearchParams({ q: query });
    return this.request(`/api/floors/${encodeURIComponent(floorId)}/find?${search}`, foundFilesSchema);
  }

  listFiles(file: FileAddress): Promise<Result<ListingView, OfficeFailure>> {
    return this.request(workspacePath(file, 'list'), listingSchema);
  }

  readFile(file: FileAddress): Promise<Result<FileContentView, OfficeFailure>> {
    return this.request(workspacePath(file, 'read'), fileContentSchema);
  }

  fileChanges(workspace: Omit<FileAddress, 'path'>): Promise<Result<readonly FileChangeView[], OfficeFailure>> {
    return this.request(workspacePath({ ...workspace, path: '' }, 'changes'), z.array(fileChangeSchema));
  }

  fileDiff(file: FileAddress): Promise<Result<FileDiffView, OfficeFailure>> {
    return this.request(workspacePath(file, 'diff'), fileDiffSchema);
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
    return this.request(`/api/terminals/${encodeURIComponent(tabId)}/history`, terminalHistorySchema);
  }

  usage({ period, by, floorId }: UsageQuery): Promise<Result<UsageReportView, OfficeFailure>> {
    const query = new URLSearchParams({ period, ...(by ? { by } : {}), ...(floorId ? { floorId } : {}) });
    return this.request(`/api/usage?${query.toString()}`, usageReportSchema);
  }

  slots(): Promise<Result<SlotsView, OfficeFailure>> {
    return this.request('/api/slots', slotsSchema);
  }

  rawUrl({ floorId, workspaceId, path }: FileAddress): string {
    const segments = path.split('/').map(encodeURIComponent).join('/');
    return `${this.origin}/api/raw/${encodeURIComponent(this.token)}/${encodeURIComponent(floorId)}/${encodeURIComponent(workspaceId)}/${segments}`;
  }

  events(handlers: EventHandlers): () => void {
    return this.stream.open(handlers);
  }

  private async typedCommand<N extends CommandName, T>(
    name: N,
    input: CommandInput<N>,
    schema: z.ZodType<T>,
  ): Promise<Result<T, OfficeFailure>> {
    const [value, failure] = await this.command(name, input);
    if (failure) return Fail(failure);
    const parsed = schema.safeParse(value);
    return parsed.success ? Ok(parsed.data) : Fail(new OfficeFailure({ name: 'InvalidReplyFailure' }));
  }

  private async request<T>(
    path: string,
    schema: z.ZodType<T>,
    options?: RequestInit,
  ): Promise<Result<T, OfficeFailure>> {
    const [value, failure] = await this.fetch(path, schema, ServerReplyFailure, options);
    return failure ? Fail(officeFailureFrom(failure)) : Ok(value);
  }
}

function workspacePath({ floorId, workspaceId, path }: FileAddress, action: string): string {
  const query = path ? `?path=${encodeURIComponent(path)}` : '';
  return `/api/floors/${encodeURIComponent(floorId)}/workspaces/${encodeURIComponent(workspaceId)}/${action}${query}`;
}

function officeFailureFrom(failure: HttpFailure): OfficeFailure {
  const described = failureViewIn(failure.error);
  if (described) return new OfficeFailure(described);
  const message = failure.error instanceof Error ? failure.error.message : undefined;
  return new OfficeFailure({ name: failure.name, ...(message ? { message } : {}) });
}
