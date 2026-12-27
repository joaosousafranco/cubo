import { COMMANDS, type CommandInput, type CommandName } from '@cubo/contract/contract/Commands';
import type {
  FileChangeView,
  FileContentView,
  FileDiffView,
  FoundFilesView,
  ListingView,
  TaskArtifactsView,
  WorkspaceView,
} from '@cubo/contract/contract/Files';
import type { FolderListing } from '@cubo/contract/contract/Folders';
import type {
  ScriptText,
  StaffingCheckView,
  TaskStartView,
  TerminalHistoryView,
} from '@cubo/contract/contract/OfficeSnapshot';
import type { ServerEvent } from '@cubo/contract/contract/ServerEvent';
import type { SlotsView, UsageQuery, UsageReportView } from '@cubo/contract/contract/Usage';
import type { TranscriptEntry } from '@cubo/contract/kernel/Transcript';
import { Fail, Ok, type Result } from '@jsfsi-core/ts-crossplatform';

import { OfficeFailure } from '../src/domain/models/OfficeFailure';
import type { PairingOutcome } from '../src/domain/models/PairingOutcome';
import type { EventHandlers, FileAddress, OfficeClient } from '../src/domain/ports/OfficeClient';

export type SentCommand = { readonly name: CommandName; readonly input: unknown };

export class FakeOfficeClient implements OfficeClient {
  readonly commands: SentCommand[] = [];
  readonly transcriptRequests: string[] = [];
  readonly folderRequests: (string | undefined)[] = [];
  /** Set when the office does not give the token raw files carry in their address. */
  rawUrlFailure: OfficeFailure | undefined;
  commandResults: Partial<Record<CommandName, Result<unknown, OfficeFailure>>> = {};
  /** What `apps.state` answers for an app on a floor, by "appId@floorId", when commandResults sets no answer. */
  appStates: Record<string, string> = {};
  /** Commands that wait for `releaseCommands` before they answer. */
  readonly heldCommands = new Set<CommandName>();
  private readonly waiting: (() => void)[] = [];
  transcripts: Record<string, readonly TranscriptEntry[]> = {};
  listing: FolderListing = {
    path: '/home/ada',
    parent: '/home',
    roots: ['/'],
    folders: [{ name: 'work', path: '/home/ada/work' }],
  };
  folderFailure: OfficeFailure | undefined;
  /** The folders asked to be made, as `path` and `name`. */
  readonly createdFolders: { readonly path: string; readonly name: string }[] = [];
  /** What createFolder answers; by default, the new empty folder. */
  createFolderResult: Result<FolderListing, OfficeFailure> | undefined;
  /** When set, createFolder waits for it before it answers. */
  createFolderGate: Promise<void> | undefined;
  /** What tasks.create and tasks.check answer; `hold` keeps them waiting. */
  startResult: Result<TaskStartView, OfficeFailure> = Fail(
    new OfficeFailure({ name: 'NotConfigured' }),
  );
  checkResult: Result<StaffingCheckView, OfficeFailure> = Fail(
    new OfficeFailure({ name: 'NotConfigured' }),
  );
  private readonly held = { starts: [] as (() => void)[], checks: [] as (() => void)[] };
  private holding = { starts: false, checks: false };
  stopped = 0;
  /** The floor's workspaces, and what each holds: listings and contents by "workspace:path". */
  workspaceList: readonly WorkspaceView[] = [
    { id: 'floor', kind: 'floor', name: 'orders-api', path: '/work/orders-api' },
  ];
  listings: Record<string, ListingView> = {};
  contents: Record<string, FileContentView> = {};
  changes: Record<string, readonly FileChangeView[]> = {};
  diffs: Record<string, FileDiffView> = {};
  artifacts: Record<string, TaskArtifactsView> = {};
  readonly fileRequests: string[] = [];
  /** What each terminal tab printed before its pane opened; `holdHistory` keeps the answers waiting. */
  histories: Record<string, TerminalHistoryView> = {};
  readonly historyRequests: string[] = [];
  /** The text of each script, by id. */
  scriptTexts: Record<string, string> = {};
  private heldHistories: (() => void)[] | undefined;
  private handlers: EventHandlers | undefined;
  /** How this page stands with the office once it asks. */
  pairing: PairingOutcome = 'paired';

  async pair(): Promise<PairingOutcome> {
    return this.pairing;
  }

  /** What the office says about the key this page holds, once asked. */
  keyHeld: boolean | undefined = true;
  private readonly keyListeners = new Set<() => void>();

  async holdsKey(): Promise<boolean | undefined> {
    return this.keyHeld;
  }

  onKeyGiven(listener: () => void): () => void {
    this.keyListeners.add(listener);
    return () => this.keyListeners.delete(listener);
  }

  /** Another tab of this browser pairs again: this page is given a key. */
  giveKey(): void {
    for (const listener of this.keyListeners) listener();
  }

  async command<N extends CommandName>(
    name: N,
    input: CommandInput<N>,
  ): Promise<Result<unknown, OfficeFailure>> {
    this.commands.push({ name, input });
    if (this.heldCommands.has(name))
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    return this.commandResults[name] ?? Ok(name === 'apps.state' ? this.appState(input) : null);
  }

  /** What the user decided about agents' proposals: the types only with an approval. */
  readonly proposalDecisions: { readonly id: string; readonly types?: readonly string[] }[] = [];
  /** What deciding a proposal answers. */
  proposalResult: Result<void, OfficeFailure> = Ok(undefined);

  async approveEventProposal(
    proposalId: string,
    types: readonly string[],
  ): Promise<Result<void, OfficeFailure>> {
    this.proposalDecisions.push({ id: proposalId, types });
    return this.proposalResult;
  }

  async declineEventProposal(proposalId: string): Promise<Result<void, OfficeFailure>> {
    this.proposalDecisions.push({ id: proposalId });
    return this.proposalResult;
  }

  private appState(input: unknown): string | null {
    const { appId, floorId } = COMMANDS['apps.state'].parse(input);
    return this.appStates[`${appId}@${floorId}`] ?? null;
  }

  /** The held commands answer. */
  releaseCommands(): void {
    this.heldCommands.clear();
    for (const resolve of this.waiting.splice(0)) resolve();
  }

  async startTask(
    input: CommandInput<'tasks.create'>,
  ): Promise<Result<TaskStartView, OfficeFailure>> {
    this.commands.push({ name: 'tasks.create', input });
    if (this.holding.starts) await new Promise<void>((resolve) => this.held.starts.push(resolve));
    return this.startResult;
  }

  async checkStaffing(
    input: CommandInput<'tasks.check'>,
  ): Promise<Result<StaffingCheckView, OfficeFailure>> {
    this.commands.push({ name: 'tasks.check', input });
    const result = this.checkResult;
    if (this.holding.checks) await new Promise<void>((resolve) => this.held.checks.push(resolve));
    return result;
  }

  /** Keeps every start (or staffing check) waiting until `release`. */
  hold(kind: 'starts' | 'checks'): void {
    this.holding[kind] = true;
  }

  release(kind: 'starts' | 'checks'): void {
    this.holding[kind] = false;
    for (const resume of this.held[kind].splice(0)) resume();
  }

  async transcript(taskId: string): Promise<Result<readonly TranscriptEntry[], OfficeFailure>> {
    this.transcriptRequests.push(taskId);
    const entries = this.transcripts[taskId];
    return entries ? Ok(entries) : Fail(new OfficeFailure({ name: 'TaskNotFoundFailure', taskId }));
  }

  async folders(path?: string): Promise<Result<FolderListing, OfficeFailure>> {
    this.folderRequests.push(path);
    return this.folderFailure ? Fail(this.folderFailure) : Ok(this.listing);
  }

  async createFolder(path: string, name: string): Promise<Result<FolderListing, OfficeFailure>> {
    this.createdFolders.push({ path, name });
    await this.createFolderGate;
    return (
      this.createFolderResult ??
      Ok({ path: `${path}/${name}`, parent: path, roots: ['/'], folders: [] })
    );
  }

  async workspaces(floorId: string): Promise<Result<readonly WorkspaceView[], OfficeFailure>> {
    this.fileRequests.push(`workspaces ${floorId}`);
    return floorId === 'floor-1' ? Ok(this.workspaceList) : missing();
  }

  /** What a search finds, by "floorId:query"; nothing found otherwise. */
  foundFiles: Record<string, string[]> = {};

  async findFiles(floorId: string, query: string): Promise<Result<FoundFilesView, OfficeFailure>> {
    this.fileRequests.push(`find ${floorId}:${query}`);
    if (floorId !== 'floor-1') return missing();
    return Ok({ paths: this.foundFiles[`${floorId}:${query}`] ?? [], truncated: false });
  }

  async listFiles(file: FileAddress): Promise<Result<ListingView, OfficeFailure>> {
    return this.found('list', file, this.listings);
  }

  async readFile(file: FileAddress): Promise<Result<FileContentView, OfficeFailure>> {
    return this.found('read', file, this.contents);
  }

  async fileChanges(
    workspace: Omit<FileAddress, 'path'>,
  ): Promise<Result<readonly FileChangeView[], OfficeFailure>> {
    return this.found('changes', { ...workspace, path: '' }, this.changes);
  }

  async fileDiff(file: FileAddress): Promise<Result<FileDiffView, OfficeFailure>> {
    return this.found('diff', file, this.diffs);
  }

  async taskFiles(taskId: string): Promise<Result<TaskArtifactsView, OfficeFailure>> {
    this.fileRequests.push(`files ${taskId}`);
    const artifacts = this.artifacts[taskId];
    return artifacts ? Ok(artifacts) : missing();
  }

  /** A task's diffs, by "taskId:path". */
  taskDiffs: Record<string, FileDiffView> = {};

  async taskDiff(taskId: string, path: string): Promise<Result<FileDiffView, OfficeFailure>> {
    this.fileRequests.push(`diff ${taskId}:${path}`);
    const diff = this.taskDiffs[`${taskId}:${path}`];
    return diff ? Ok(diff) : missing();
  }

  async terminalHistory(tabId: string): Promise<Result<TerminalHistoryView, OfficeFailure>> {
    this.historyRequests.push(tabId);
    if (this.heldHistories) await new Promise<void>((resolve) => this.heldHistories?.push(resolve));
    const history = this.histories[tabId];
    return history ? Ok(history) : Fail(new OfficeFailure({ name: 'TerminalNotFoundFailure' }));
  }

  async scriptText(scriptId: string): Promise<Result<ScriptText, OfficeFailure>> {
    const text = this.scriptTexts[scriptId];
    return text === undefined
      ? Fail(new OfficeFailure({ name: 'KeptScriptNotFoundFailure' }))
      : Ok({ text });
  }

  holdHistory(): void {
    this.heldHistories = [];
  }

  releaseHistory(): void {
    const held = this.heldHistories ?? [];
    this.heldHistories = undefined;
    for (const resolve of held) resolve();
  }

  /** What usage and slots answer; the usage queries asked, in order. */
  usageResult: Result<UsageReportView, OfficeFailure> = Fail(
    new OfficeFailure({ name: 'NotConfigured' }),
  );
  slotsResult: Result<SlotsView, OfficeFailure> = Fail(
    new OfficeFailure({ name: 'NotConfigured' }),
  );
  readonly usageRequests: UsageQuery[] = [];
  slotsRequests = 0;

  async usage(query: UsageQuery): Promise<Result<UsageReportView, OfficeFailure>> {
    this.usageRequests.push(query);
    return this.usageResult;
  }

  async slots(): Promise<Result<SlotsView, OfficeFailure>> {
    this.slotsRequests += 1;
    return this.slotsResult;
  }

  async rawUrl({ workspaceId, path }: FileAddress): Promise<Result<string, OfficeFailure>> {
    if (this.rawUrlFailure) return Fail(this.rawUrlFailure);
    return Ok(`/raw/${workspaceId}/${path}`);
  }

  private found<T>(
    action: string,
    file: FileAddress,
    from: Record<string, T>,
  ): Result<T, OfficeFailure> {
    const key = action === 'changes' ? file.workspaceId : `${file.workspaceId}:${file.path}`;
    this.fileRequests.push(`${action} ${key}`);
    const value = from[key];
    return value === undefined ? missing() : Ok(value);
  }

  events(handlers: EventHandlers): () => void {
    this.handlers = handlers;
    return () => {
      this.stopped += 1;
    };
  }

  emit(event: ServerEvent): void {
    this.handlers?.onEvent(event);
  }

  status(status: 'online' | 'offline'): void {
    this.handlers?.onStatus(status);
  }
}

function missing<T>(): Result<T, OfficeFailure> {
  return Fail(new OfficeFailure({ name: 'FileNotFoundFailure' }));
}
